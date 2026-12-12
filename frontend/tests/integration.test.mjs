import assert from 'node:assert/strict';
import test from 'node:test';
import { LinkDownloader, mapInspection } from '../src/lib/integration.ts';

const source = {source_id:'b'.repeat(32),source_token:'private_source',media:{title:'Real title'},
  video_options:[{resolution:720,output_format:'mp4'}],audio_options:['mp3','m4a']};
const accepted = {job_id:'a'.repeat(32),access_token:'private_job'};
const completed = {status:'completed',stage:'completed',progress:100,output:{size_bytes:16}};
function fakeApi(statuses = [completed]) {
  return {
    created:[], downloaded:[], cancelled:[],
    async inspectUrl() { return source; },
    async createJob(capability, selection) { this.created.push({capability,selection}); return accepted; },
    async getJobStatus() { const status = statuses.shift() ?? completed; if (status instanceof Error) throw status; return status; },
    async downloadJob(job, options) { this.downloaded.push({job,options}); return {blob:new Blob(['test']),filename:'result.mp4'}; },
    async cancelJob(job) { this.cancelled.push(job); },
  };
}

test('maps only backend output options to stable selections, including audio-only sources', () => {
  const mapped = mapInspection(source);
  assert.equal(mapped.title,'Real title');
  assert.deepEqual(mapped.formats.filter(f=>f.type==='video').map(f=>f.id),['video-mp4-720']);
  assert.deepEqual(mapped.formats.find(f=>f.id==='audio-mp3-192').selection,
    {output_type:'audio',output_format:'mp3',audio_bitrate_kbps:192});
  assert.ok(mapInspection({...source,video_options:[]}).formats.every(f=>f.type==='audio'));
  assert.ok(mapInspection({...source,audio_options:[]}).formats.every(f=>f.type==='video'));
  assert.throws(()=>mapInspection({...source,video_options:[],audio_options:[]}),/No downloadable/);
});

test('waits for job completion and downloads using the job capability and expected size', async () => {
  const api = fakeApi([{status:'queued'}, {status:'processing',progress:50}, completed]);
  const downloader = new LinkDownloader(api,0);
  await downloader.inspect('https://example.com/video.mp4');
  const updates=[];
  await downloader.download('video-mp4-720',status=>updates.push(status?.status));
  assert.deepEqual(updates,['queued','processing','completed',undefined]);
  assert.deepEqual(api.created[0].selection,{output_type:'video',output_format:'mp4',resolution:720});
  assert.equal(api.downloaded[0].job.access_token,'private_job');
  assert.equal(api.downloaded[0].options.expectedSizeBytes,16);
  assert.equal(api.created.length,1);
  await downloader.download('video-mp4-720',()=>{});
  assert.equal(api.created.length,1,'Download again reuses the completed job');
});

test('retry after a polling outage resumes the same job', async () => {
  const api=fakeApi([new Error('Service unavailable'),completed]);
  const downloader=new LinkDownloader(api,0);
  await downloader.inspect('https://example.com/video.mp4');
  await assert.rejects(downloader.download('audio-mp3-192',()=>{}),/Service unavailable/);
  await downloader.download('audio-mp3-192',()=>{});
  assert.equal(api.created.length,1);
});

test('failed preparation stays visible and a retry creates a fresh job', async () => {
  const api=fakeApi([{status:'failed',error:{message:'Source is unavailable'}},completed]);
  const downloader=new LinkDownloader(api,0);
  await downloader.inspect('https://example.com/video.mp4');
  await assert.rejects(downloader.download('video-mp4-720',()=>{}),/Source is unavailable/);
  assert.equal(api.downloaded.length,0);
  await downloader.download('video-mp4-720',()=>{});
  assert.equal(api.created.length,2);
});

test('reset aborts polling, cancels the owned job, and requires a new inspection', async () => {
  const api=fakeApi([{status:'queued'}]);
  const downloader=new LinkDownloader(api,10000);
  await downloader.inspect('https://example.com/video.mp4');
  const pending=downloader.download('video-mp4-720',()=>downloader.reset());
  await assert.rejects(pending,/Aborted/);
  assert.equal(api.cancelled[0],accepted);
  assert.equal(api.downloaded.length,0);
  await assert.rejects(downloader.download('video-mp4-720',()=>{}),/Add your media link again/);
});

test('large results are refused before buffering the authenticated response', async () => {
  const api=fakeApi([{...completed,output:{size_bytes:257*1024*1024}}]);
  const downloader=new LinkDownloader(api,0);
  await downloader.inspect('https://example.com/video.mp4');
  await assert.rejects(downloader.download('video-mp4-720',()=>{}),/256 MB/);
  assert.equal(api.downloaded.length,0);
});
