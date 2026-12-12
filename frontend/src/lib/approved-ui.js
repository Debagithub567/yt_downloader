import { LinkDownloader } from "./integration.ts";
import { saveDownloadedResult } from "./api/media.ts";

// Preserve the exported design's DOM and render templates.
export function initialize(root) {
const $ = selector => root.querySelector(selector), panel = $('#panel');
const downloader = new LinkDownloader();
const state = {step:1,tab:'link',url:'',file:null,objectUrl:null,data:null,type:'video',selected:null,busy:false,completed:false};
let disposed = false;
const icon=id=>`<svg aria-hidden="true"><use href="#${id==='download'?'icon-download':id}"/></svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function setStep(n){state.step=n;for(let i=1;i<=3;i++){const el=$('#step'+i);el.className='step'+(i===n?' active':i<n?' complete':'');el.removeAttribute('aria-current');if(i===n)el.setAttribute('aria-current','step');el.querySelector('span').textContent=i<n?'✓':'0'+i;}render();}
function error(msg){let el=$('#error');if(!el){el=document.createElement('div');el.id='error';el.className='error';el.setAttribute('role','alert');panel.append(el);}el.textContent=msg;}
function render(){
if(state.step===1){panel.innerHTML=`<div class="panel-head"><div><h2>Start with something good.</h2><p>Drop in a link. We’ll take it from here.</p></div><span class="mini-icon">${icon('link')}</span></div><div class="tabs" role="tablist" aria-label="Media source"><button role="tab" aria-selected="${state.tab==='link'}" class="tab ${state.tab==='link'?'selected':''}" id="link-tab">${icon('link')}Paste a link</button><button role="tab" aria-selected="${state.tab==='file'}" class="tab ${state.tab==='file'?'selected':''}" id="file-tab">${icon('upload')}Upload a file</button></div><form id="media-form">${state.tab==='link'?`<label class="field-label" for="media-url">Video link</label><div class="input-wrap">${icon('link')}<input id="media-url" type="url" required placeholder="Paste your video link here…" value="${esc(state.url)}" autocomplete="off" aria-describedby="url-hint"><button class="paste-btn" type="button" id="paste">Paste</button></div><p class="hint" id="url-hint">YouTube, Instagram, Facebook, X, or a direct media link.</p>`:`<label class="dropzone" for="file-input">${icon('upload')}<span id="file-name">${state.file?esc(state.file.name):'Choose a file or drop it here'}</span><small>Video or audio · Files stay on your device</small><input class="hidden" id="file-input" type="file" accept="video/*,audio/*"></label>`}<button class="primary" type="submit">${icon('download')}Find download options</button><p class="privacy">${icon('lock')}No account needed. Just your link and a little magic.</p></form>`;
$('#link-tab').onclick=()=>{state.tab='link';render()};$('#file-tab').onclick=()=>{state.tab='file';render()};
if(state.tab==='link'){$('#media-url').oninput=e=>state.url=e.target.value; if(navigator.clipboard&&window.isSecureContext){$('#paste').style.display='block';$('#paste').onclick=async()=>{try{const v=await navigator.clipboard.readText();state.url=v;$('#media-url').value=v;}catch{error('Paste your link into the field using your keyboard.')}};}}
else {$('#file-input').onchange=e=>pickFile(e.target.files[0]);const dz=$('.dropzone');dz.ondragover=e=>{e.preventDefault();dz.style.borderColor='#7255e8'};dz.ondragleave=()=>dz.style.borderColor='';dz.ondrop=e=>{e.preventDefault();dz.style.borderColor='';pickFile(e.dataTransfer.files[0])};}
$('#media-form').onsubmit=e=>{e.preventDefault();resolveMedia()};
}else if(state.step===2){const formats=state.data.formats.filter(f=>f.type===state.type);if(!formats.find(f=>f.id===state.selected))state.selected=formats[0]?.id;panel.innerHTML=`<button class="back" id="back">Back to your media</button><div class="panel-head" style="margin-bottom:8px"><div><h2>A format for every plan.</h2><p>Choose how you’d like to keep it.</p></div><span class="mini-icon">${icon('video')}</span></div><div class="media-card"><div class="media-art">${icon(state.type==='audio'?'music':'video')}</div><div class="media-copy"><strong>${esc(state.data.title)}</strong><p>${esc(state.data.platform)} · ${state.tab==='file'?'Local file':'Ready to prepare'}</p></div></div><div class="format-tabs" role="tablist" aria-label="Output type">${['video','audio'].filter(t=>state.data.formats.some(f=>f.type===t)).map(t=>`<button class="${state.type===t?'selected':''}" role="tab" aria-selected="${state.type===t}" data-type="${t}">${icon(t==='video'?'video':'music')} ${t==='video'?'Video':'Audio only'}</button>`).join('')}</div><div class="qualities" role="group" aria-label="Available qualities">${formats.map(f=>`<button class="quality ${state.selected===f.id?'selected':''}" aria-pressed="${state.selected===f.id}" data-format="${esc(f.id)}"><strong>${esc(f.label)}</strong><small>${esc(f.detail||f.extension||'')}</small></button>`).join('')}</div><button class="primary" id="continue">${icon('download')}Continue to download</button>`;
$('#back').onclick=()=>setStep(1);root.querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>{state.completed=false;state.type=b.dataset.type;render()});root.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>{state.completed=false;state.selected=b.dataset.format;render()});$('#continue').onclick=()=>setStep(3);
}else{const f=state.data.formats.find(f=>f.id===state.selected);panel.innerHTML=`<button class="back" id="back">Back to formats</button><div class="success"><span class="success-icon">${icon('check')}</span><h2>${(state.completed||state.tab==='file'?'The good stuff is ready.':'Your format is selected.')}</h2><p>${(state.completed||state.tab==='file'?'Your media, your way. Save it to your device.':'We’ll prepare your file when you download.')}</p></div><div class="media-card"><div class="media-art">${icon(state.type==='audio'?'music':'video')}</div><div class="media-copy"><strong>${esc(state.data.title)}</strong><p>${esc(f.label)} · ${esc(f.extension||'Original format')} </p></div></div>${`<button class="primary" id="download">${icon('download')}Download ${esc(f.extension||'file')}</button>`}<button class="secondary" id="restart">Save something else</button>`;$('#back').onclick=()=>setStep(2);$('#restart').onclick=()=>{if(state.objectUrl)URL.revokeObjectURL(state.objectUrl);downloader.reset();Object.assign(state,{completed:false,url:'',file:null,objectUrl:null,data:null,tab:'link'});setStep(1)};if($('#download'))$('#download').onclick=download;
}}
function pickFile(file){if(!file)return;if(!file.size){error('Choose a non-empty media file.');return;}if(!/^(video|audio)\//.test(file.type)){error('Choose a video or audio file.');return;}if(state.objectUrl)URL.revokeObjectURL(state.objectUrl);state.file=file;state.objectUrl=URL.createObjectURL(file);render();}

function lockControls() {
  panel.setAttribute('aria-busy', String(state.busy));
  panel.querySelectorAll('button,input').forEach(el => el.disabled = state.busy);
}
async function resolveMedia() {
  if (state.busy) return;
  $('#error')?.remove();
  state.completed = false;
  if (state.tab === 'file') {
    if (!state.file) return error('Choose a media file to continue.');
    downloader.reset();
    state.type = state.file.type.startsWith('audio') ? 'audio' : 'video';
    state.data = {title:state.file.name,platform:'Your device',formats:[{
      id:'original',type:state.type,label:'Original',detail:'Unchanged file',
      extension:state.file.name.split('.').pop().toUpperCase(),downloadUrl:state.objectUrl
    }]};
    state.selected = 'original';
    setStep(2);
    return;
  }
  let url;
  try {
    url = new URL(state.url.trim());
    if (!['http:','https:'].includes(url.protocol) || !url.hostname.includes('.')) throw Error();
  } catch { return error('Paste a complete video URL, starting with https://.'); }
  state.url = url.href;
  state.busy = true;
  lockControls();
  $('#media-form .primary').innerHTML = '<span class="spinner"></span>Finding the good stuff…';
  try {
    const data = await downloader.inspect(state.url);
    if (disposed) return;
    state.data = data;
    state.type = data.formats.some(f => f.type === 'video') ? 'video' : 'audio';
    state.selected = data.formats.find(f => f.id === 'video-mp4-1080')?.id || data.formats[0].id;
    setStep(2);
  } catch (e) {
    if (disposed) return;
    render();
    error(e.message);
  } finally {
    state.busy = false;
    if (!disposed) lockControls();
  }
}
async function download() {
  if (state.busy) return;
  $('#error')?.remove();
  const format = state.data.formats.find(f => f.id === state.selected);
  const button = $('#download');
  state.busy = true;
  lockControls();
  button.innerHTML = '<span class="spinner"></span>Preparing your download…';
  try {
    if (state.tab === 'file') {
      const link = document.createElement('a');
      link.href = state.objectUrl;
      link.download = state.file.name;
      document.body.append(link);
      link.click();
      link.remove();
    } else {
      const result = await downloader.download(format.id, status => {
        if (disposed) return;
        const stages = { queued:'Waiting for a worker', acquiring:'Getting your media',
          inspecting:'Checking your media', processing:'Preparing your file',
          converting:'Converting your media', finalizing:'Finishing your file' };
        const text = status ? (stages[status.stage] || 'Preparing your file') +
          (status.progress == null ? '…' : ` · ${status.progress}%`) : 'Saving your file…';
        button.innerHTML = '<span class="spinner"></span>';
        button.append(document.createTextNode(text));
      });
      if (disposed) return;
      saveDownloadedResult(result);
    }
    state.completed = true;
    $('.success h2').textContent = 'The good stuff is ready.';
    $('.success p').textContent = 'Your media, your way. Save it to your device.';
    button.innerHTML = icon('check') + 'Download again';
  } catch (e) {
    if (disposed) return;
    error(e.message);
    button.innerHTML = icon('download') + 'Try download again';
  } finally {
    state.busy = false;
    if (!disposed) lockControls();
  }
}
const dialogs = {
  about:['Keep the good stuff.','Save public YouTube, Instagram, Facebook, and X posts, or approved direct media links. Choose an available format and we’ll prepare it for you. Local files can be saved unchanged.'],
  privacy:['Your media. Your business.','Pasted links are sent to the media service for inspection and processing. Local files stay on your device. Prepared files are stored temporarily; no account is needed. Only save content you own or have permission to download.']
};
root.querySelectorAll('[data-dialog]').forEach(button => button.onclick = () => {
  const dialog = dialogs[button.dataset.dialog];
  $('#dialog-title').textContent = dialog[0];
  $('#dialog-copy').textContent = dialog[1];
  $('#dialog').showModal();
});
$('#close-dialog').onclick = () => $('#dialog').close();
$('#dialog').onclick = event => { if (event.target === $('#dialog')) $('#dialog').close(); };
render();
return () => {
  disposed = true;
  downloader.reset();
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
};
}
