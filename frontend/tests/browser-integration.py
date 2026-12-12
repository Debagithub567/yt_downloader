"""Approved frontend: contract-driven browser checks and optional real download.

Requires a running frontend at localhost:3000 and Python playwright + Chromium.
Pass --live-url to exercise the real API, Redis, worker and file delivery too.
"""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base-url', default='http://localhost:3000')
parser.add_argument('--executable-path')
parser.add_argument('--live-url')
parser.add_argument('--live-fixture', action='store_true', help='Use generated media with the real API/worker')
args = parser.parse_args()

with tempfile.TemporaryDirectory(prefix='media-browser-') as directory:
    root = Path(directory)
    fixture = root / 'fixture.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24',
                    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1', '-c:v', 'libx264',
                    '-preset', 'ultrafast', '-c:a', 'aac', str(fixture)], check=True)
    media = {'title':'Actual media title', 'video_streams':[], 'audio_streams':[]}
    source = {'source_id':'b'*32,'source_token':'private_source', 'expires_at':'2099-01-01T00:00:00Z',
              'media':media,'video_options':[{'resolution':360,'video_action':'copy',
              'audio_action':'copy','output_format':'mp4'}],'audio_options':['mp3','m4a']}
    accepted = {'job_id':'a'*32,'access_token':'private_job','status':'queued','status_url':'/api/v1/jobs/'+'a'*32}
    completed = {'job_id':'a'*32,'status':'completed','stage':'completed','progress':100,'attempt':1,
                 'created_at':'2026-12-12T00:00:00Z','updated_at':'2026-12-12T00:00:00Z',
                 'expires_at':'2099-01-01T00:00:00Z','output_format':'mp4',
                 'output':{'format':'mp4','size_bytes':fixture.stat().st_size,'media':media},
                 'download_url':'/api/v1/jobs/'+'a'*32+'/download'}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=args.executable_path)
        page = browser.new_page(accept_downloads=True, viewport={'width':1440,'height':1000})
        failures = []
        page.on('pageerror', lambda error: failures.append(str(error)))
        mode = {'value':'normal', 'polls':0}
        requests = []
        def route_api(route):
            request = route.request
            requests.append(request)
            if request.url.endswith('/media/inspect'):
                if mode['value'] == 'error':
                    route.fulfill(status=400,json={'detail':'This source is unsupported.'})
                    return
                response = dict(source)
                if mode['value'] == 'audio': response['video_options'] = []
                if mode['value'] == 'video': response['audio_options'] = []
                if mode['value'] == 'empty':
                    response['video_options'], response['audio_options'] = [], []
                route.fulfill(status=201,json=response)
            elif request.url.endswith('/jobs'):
                payload = request.post_data_json
                assert payload['source_token'] == source['source_token']
                assert payload['resolution'] == 360 and payload['output_format'] == 'mp4'
                route.fulfill(status=202,json=accepted)
            else:
                assert request.headers['authorization'] == 'Bearer private_job'
                assert 'private_job' not in request.url
                if request.url.endswith('/download'):
                    route.fulfill(status=200,body=fixture.read_bytes(),headers={
                        'Content-Type':'video/mp4','Content-Length':str(fixture.stat().st_size),
                        'Content-Disposition':"attachment; filename*=UTF-8''fixture.mp4"})
                else:
                    mode['polls'] += 1
                    route.fulfill(status=200,json=completed if mode['polls'] > 1 else {
                        **completed,'status':'processing','stage':'processing','progress':50})
        page.route('**/api/v1/**', route_api)
        def start():
            page.goto(args.base_url)
            page.locator('#media-url').fill('https://example.com/clip.mp4')
            page.get_by_role('button',name='Find download options').click()
        start()
        expect(page.locator('.media-copy strong')).to_have_text('Actual media title')
        assert page.locator('[data-format="video-mp4-360"]').count() == 1
        assert page.locator('[data-format="video-mp4-1080"]').count() == 0
        page.locator('[data-type="audio"]').click()
        page.locator('[data-format="audio-mp3-192"]').click()
        page.locator('#continue').click()
        expect(page.locator('.media-copy p')).to_contain_text('192 kbps')
        page.locator('#back').click()
        page.locator('[data-type="video"]').click()
        page.locator('#continue').click()
        expect(page.locator('.success h2')).to_have_text('Your format is selected.')
        with page.expect_download() as saved:
            page.locator('#download').click()
        downloaded = root / saved.value.suggested_filename
        saved.value.save_as(downloaded)
        assert downloaded.read_bytes() == fixture.read_bytes()
        expect(page.locator('.success h2')).to_have_text('The good stuff is ready.')
        for value in ['audio','video']:
            mode['value'] = value
            start()
            expect(page.locator('[data-type]')).to_have_count(1)
            assert page.locator('[data-type]').get_attribute('data-type') == value
        for value in ['empty','error']:
            mode['value'] = value
            start()
            expect(page.locator('#error')).to_be_visible()
            expect(page.locator('#media-url')).to_have_value('https://example.com/clip.mp4')
        page.goto(args.base_url)
        page.locator('#file-tab').click()
        page.get_by_role('button',name='Find download options').click()
        expect(page.locator('#error')).to_have_text('Choose a media file to continue.')
        page.locator('#file-input').set_input_files(fixture)
        page.get_by_role('button',name='Find download options').click()
        page.locator('#continue').click()
        before = len(requests)
        with page.expect_download() as local:
            page.locator('#download').click()
        local_path = root / 'unchanged.mp4'
        local.value.save_as(local_path)
        assert local_path.read_bytes() == fixture.read_bytes()
        assert len(requests) == before, 'Local files must stay in the browser'
        page.locator('#restart').click()
        for width in [1440,390]:
            page.set_viewport_size({'width':width,'height':950})
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        assert not failures, failures
        print('Browser contract checks passed: real format mapping, selection, polling, authenticated file bytes, errors, local-file bytes and mobile layout.')
        if args.live_url or args.live_fixture:
            page.unroute('**/api/v1/**',route_api)
            if args.live_fixture:
                response = page.request.post(args.base_url + '/api/v1/media/inspect', data=fixture.read_bytes(),
                    headers={'Content-Type':'application/octet-stream','X-Filename':'fixture.mp4'})
                assert response.status == 201, response.status
                inspected = response.json()
                page.route('**/api/v1/media/inspect',lambda route:route.fulfill(status=201,json=inspected))
            page.goto(args.base_url)
            page.locator('#media-url').fill(args.live_url or 'https://example.com/generated-fixture.mp4')
            page.get_by_role('button',name='Find download options').click()
            expect(page.locator('[data-format="video-mp4-360"]')).to_be_visible(timeout=120000)
            page.locator('[data-format="video-mp4-360"]').click()
            page.locator('#continue').click()
            with page.expect_download(timeout=600000) as live:
                page.locator('#download').click()
            result = root / 'live.mp4'
            live.value.save_as(result)
            checked = subprocess.run(['ffprobe','-v','error','-show_streams','-of','json',str(result)],
                                     check=True,capture_output=True,timeout=30)
            streams = json.loads(checked.stdout)['streams']
            assert any(s['codec_type']=='video' and min(s['width'],s['height'])==360 for s in streams)
            assert any(s['codec_type']=='audio' for s in streams)
            assert not failures, failures
            print(f'Real processing ({"generated fixture" if args.live_fixture else "public link"}): browser → proxy → API → queue → worker → playable 360p MP4 passed ({result.stat().st_size} bytes).')
        browser.close()
