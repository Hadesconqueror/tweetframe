
import express from 'express'

const app = express()
const PORT = process.env.PORT || 3001

app.get('/api/video', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')

  try {
    const videoUrl = req.query.url

    if (!videoUrl) {
      return res.status(400).send('Video URL is required')
    }

    const parsedUrl = new URL(videoUrl)

    // Only allow X's video host.
    if (parsedUrl.hostname !== 'video.twimg.com') {
      return res.status(403).send('Video host not allowed')
    }

    const headers = {
      'User-Agent': 'Mozilla/5.0',
      'Accept': '*/*',
    }

    // Forward browser Range requests for streaming and seeking.
    if (req.headers.range) {
      headers.Range = req.headers.range
    }

    const response = await fetch(videoUrl, { headers })

    if (!response.ok && response.status !== 206) {
      return res.status(response.status).send('Could not retrieve video')
    }

    res.status(response.status)

    const contentType = response.headers.get('content-type')
    const contentLength = response.headers.get('content-length')
    const contentRange = response.headers.get('content-range')
    const acceptRanges = response.headers.get('accept-ranges')

    if (contentType) res.setHeader('Content-Type', contentType)
    if (contentLength) res.setHeader('Content-Length', contentLength)
    if (contentRange) res.setHeader('Content-Range', contentRange)

    res.setHeader('Accept-Ranges', acceptRanges || 'bytes')
    res.setHeader('Cache-Control', 'no-store')

    if (!response.body) {
      return res.end()
    }

    for await (const chunk of response.body) {
      if (res.destroyed) break
      if (!res.write(chunk)) {
        await new Promise(resolve => res.once('drain', resolve))
      }
    }

    res.end()
  } catch (error) {
    console.error('VIDEO PROXY ERROR:', error)
    if (!res.headersSent) {
      res.status(500).send('Video proxy failed')
    } else {
      res.destroy(error)
    }
  }
})

app.listen(PORT, () => {
  console.log(`Video proxy running at http://localhost:${PORT}`)
})
