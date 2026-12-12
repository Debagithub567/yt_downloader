# Media Downloader frontend

A responsive, buildless HTML/CSS/JavaScript frontend based on the supplied visual reference.

## Run
Serve `dist/` with any static HTTP server. The deployed build is `dist/index.html`.

## Connect your backend
Set `window.MEDIA_DOWNLOADER_API = 'https://your-api.example'` in a script before the main application script. Until configured, link resolution explicitly uses sample results and does not offer a fake download. Local uploads can be downloaded unchanged.

The API should permit the frontend origin through its CORS configuration.

### POST /resolve
Request: `{"url":"https://..."}`
Response:
```json
{
  "title": "Video title",
  "platform": "YouTube",
  "formats": [
    {
      "id": "1080p-mp4",
      "type": "video",
      "label": "1080p",
      "detail": "Full HD · MP4",
      "extension": "MP4",
      "downloadUrl": "https://your-api.example/file/..."
    }
  ]
}
```
Return only qualities available for that media. Audio formats use `"type":"audio"`. `downloadUrl` may be omitted if a preparation call is needed.

### POST /download
Request: `{"url":"https://...","formatId":"1080p-mp4"}`
Response: `{"downloadUrl":"https://..."}`

For cross-origin download URLs, return a Content-Disposition attachment header from the backend. The browser may otherwise open the media in another tab.

## Verification
Browser checked: initial layout, link submission, available sample formats, switching to audio, quality selection retained in final step, restarting, upload tab, missing-file error. Real API integration is pending backend details. Local uploads preserve the original; no browser-side transcoding is implemented.
