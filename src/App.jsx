
import { useState, useRef } from 'react'
import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  MediaStreamVideoTrackSource,
  MediaStreamAudioTrackSource,
  Quality,
} from 'mediabunny'

import './App.css'

function formatTweetDate(dateValue) {
  if (!dateValue) return ''

  const date = new Date(dateValue)
  if (Number.isNaN(date.getTime())) return dateValue

  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)

  const calendarDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)

  return `${time} · ${calendarDate}`
}

function formatViewCount(value) {
  return new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(Number(value) || 0)
}

function App() {
  const [tweetUrl, setTweetUrl] = useState('')
  const [tweet, setTweet] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [aspectRatio, setAspectRatio] = useState('9:16')

const formats = {
  '9:16': { width: 1080, height: 1920 },
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1920, height: 1080 },
}

  const videoRef = useRef(null)


  // FETCH TWEET
  async function fetchTweet() {
    setError('')
    setTweet(null)

    const match = tweetUrl.match(/\/status\/(\d+)/)

    if (!match) {
      setError('Please enter a valid public X post URL.')
      return
    }

    setLoading(true)

    try {
      const response = await fetch(
        `https://api.fxtwitter.com/2/status/${match[1]}`
      )

      if (!response.ok) {
        throw new Error('Could not retrieve this post. Try another link.')
      }

      const data = await response.json()

      if (data.code !== 200 || !data.status) {
        throw new Error('This post could not be found or accessed.')
      }

      const status = data.status
      const author = status.author || {}
      console.log('FULL TWEET DATA:', status)

      const videos = status.media?.videos || []

      const video = videos[0] ||
        status.media?.all?.find(
          (item) => item.type === 'video' || item.type === 'gif'
        )

      const formats = video?.formats || []

      // Prefer H.264 MP4.
      const mp4Formats = formats.filter(
        (format) =>
          format.container === 'mp4' &&
          (format.codec === 'h264' || !format.codec)
      )

      mp4Formats.sort(
        (a, b) => (b.bitrate || 0) - (a.bitrate || 0)
      )

      const fallbackFormats = formats
        .filter((format) => format.container === 'mp4')
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))

      const selectedFormat = mp4Formats[0] || fallbackFormats[0]

      const originalVideoUrl = selectedFormat?.url || video?.url || ''

      const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001'

      const videoUrl = originalVideoUrl
        ? `${API_BASE_URL}/api/video?url=${encodeURIComponent(originalVideoUrl)}`
        : ''
        
      console.log('VIDEO DIAGNOSTICS:', {
        video,
        formats: video?.formats,
        selectedFormat,
        videoUrl,
      })

      setTweet({
        name: author.name || 'Unknown',
        username: author.screen_name || 'unknown',
        avatar: author.avatar_url || '',
        text: status.text || '',
        date: status.created_at || '',
        video: videoUrl,
        thumbnail: video?.thumbnail_url || '',
        hasVideo: Boolean(video),
        likes: status.likes ?? 0,
        reposts: status.reposts ?? 0,
        replies: status.replies ?? 0,
        views: status.views ?? 0,
        bookmarks: status.bookmarks ?? 0,
        quotes: status.quotes ?? 0,
      })

    } catch (err) {
      setError(
        err.message || 'Something went wrong. Please try again.'
      )
    } finally {
      setLoading(false)
    }
  }

async function exportVideo() {
  console.log('EXPORT BUTTON CLICKED')

  const video = videoRef.current

  if (!video || video.readyState < 2) {
    setError('Wait for the video to finish loading.')
    return
  }

  let stream
  let audioStream
  let animationId
  let output
  let videoSource
  let audioSource
  let finished = false

  try {
    setExporting(true)
    setError('Preparing MP4 encoder...')
    const canvas = document.createElement('canvas')
    const format = formats[aspectRatio]

    canvas.width = format.width
    canvas.height = format.height

    const ctx = canvas.getContext('2d')

    if (!ctx) {
      throw new Error('Canvas unavailable.')
    }

    // Load profile picture.
    let avatar = null

    if (tweet.avatar) {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.src = tweet.avatar

      try {
        await image.decode()
        avatar = image
      } catch {
        console.log('Could not load profile picture.')
      }
    }

    // Pause and return the source video to its beginning.
    video.pause()

    if (video.currentTime > 0.05) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          video.removeEventListener('seeked', handleSeeked)
          reject(new Error('Could not reset the video before export.'))
        }, 10000)

        function handleSeeked() {
          clearTimeout(timeout)
          resolve()
        }

        video.addEventListener('seeked', handleSeeked, { once: true })
        video.currentTime = 0
      })
    }

    // Capture the canvas and original video audio.
    stream = canvas.captureStream(30)
    audioStream = video.captureStream()

    const canvasTrack = stream.getVideoTracks()[0]
    const audioTrack = audioStream.getAudioTracks()[0]

    if (!canvasTrack) {
      throw new Error('Could not capture the canvas video.')
    }

  
    // Create MP4 output.
    const target = new BufferTarget()

    output = new Output({
      format: new Mp4OutputFormat({
        fastStart: 'in-memory',
      }),
      target,
    })

    // Encode canvas video as H.264.
    videoSource = new MediaStreamVideoTrackSource(canvasTrack, {
      codec: 'avc',
      quality: new Quality({
        bitrate: 600000,
      }),
    })

    // Encode original audio as AAC.
    output.addVideoTrack(videoSource, { frameRate: 30 })

if (audioTrack) {
  audioSource = new MediaStreamAudioTrackSource(audioTrack, {
    codec: 'aac',
    quality: new Quality({ bitrate: 96000 }),
  })

  output.addAudioTrack(audioSource)
}

    // Surface encoder errors.
    videoSource.errorPromise.catch((err) => {
      console.error('VIDEO ENCODER ERROR:', err)
    })

  audioSource?.errorPromise?.catch((error) => {
  console.error('AUDIO ENCODING ERROR:', error)
    })

    // Draw the complete tweet composition.


function drawFrame() {
  const W = canvas.width
  const H = canvas.height

  const scale = Math.min(W / 1080, 1.2)
  const margin = 76 * scale
  const avatarSize = 100 * scale
  const avatarX = margin
  const avatarY = H * 0.055
  const contentX = avatarX + avatarSize + 34 * scale
  const contentWidth = W - contentX - margin

  // Background
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, W, H)

  // Profile picture
  if (avatar) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(
      avatarX + avatarSize / 2,
      avatarY + avatarSize / 2,
      avatarSize / 2,
      0,
      Math.PI * 2
    )
    ctx.clip()
    ctx.drawImage(avatar, avatarX, avatarY, avatarSize, avatarSize)
    ctx.restore()
  } else {
    ctx.fillStyle = '#333639'
    ctx.beginPath()
    ctx.arc(
      avatarX + avatarSize / 2,
      avatarY + avatarSize / 2,
      avatarSize / 2,
      0,
      Math.PI * 2
    )
    ctx.fill()
  }

  // Display name
  ctx.fillStyle = '#ffffff'
  ctx.font = `bold ${34 * scale}px Arial`
  ctx.textAlign = 'left'
  ctx.fillText(tweet.name, contentX, avatarY + 38 * scale, contentWidth * 0.75)

  // Username
  ctx.fillStyle = '#71767b'
  ctx.font = `${28 * scale}px Arial`
  ctx.fillText(`@${tweet.username}`, contentX, avatarY + 85 * scale, contentWidth * 0.75)

  // X logo
  ctx.fillStyle = '#ffffff'
  ctx.font = `bold ${48 * scale}px Arial`
  ctx.textAlign = 'right'
  ctx.fillText('𝕏', W - margin, avatarY + 45 * scale)
  ctx.textAlign = 'left'

  // Tweet text
  ctx.fillStyle = '#ffffff'
  ctx.font = `${34 * scale}px Arial`

  const words = tweet.text.split(/\s+/)
  const lines = []
  let line = ''

  for (const word of words) {
    const test = line ? `${line} ${word}` : word

    if (ctx.measureText(test).width > contentWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = test
    }
  }

  if (line) lines.push(line)

  let y = Math.max(avatarY + 180 * scale, H * 0.148)
  const lineHeight = 49 * scale

  for (const textLine of lines) {
    ctx.fillText(textLine, contentX, y)
    y += lineHeight
  }

  // Video
  const videoTop = y + 35 * scale
  const bottomReserve = 220 * scale
  const availableHeight = Math.max(
    0,
    Math.min(950 * scale, H - videoTop - bottomReserve)
  )

  let videoBottom = videoTop

  if (video.videoWidth && video.videoHeight && availableHeight > 0) {
    const videoScale = Math.min(
      contentWidth / video.videoWidth,
      availableHeight / video.videoHeight
    )

    const width = video.videoWidth * videoScale
    const height = video.videoHeight * videoScale

    ctx.save()
    ctx.beginPath()
    ctx.roundRect(contentX, videoTop, width, height, 28 * scale)
    ctx.clip()
    ctx.drawImage(video, contentX, videoTop, width, height)
    ctx.restore()

    videoBottom = videoTop + height
  }

  // Posting time and views
  const metadataY = videoBottom + 55 * scale

  ctx.fillStyle = '#71767b'
  ctx.font = `${25 * scale}px Arial`
  ctx.textAlign = 'left'
  ctx.fillText(formatTweetDate(tweet.date), contentX, metadataY, contentWidth * 0.6)

  ctx.textAlign = 'right'
  ctx.fillText(
    `${formatViewCount(tweet.views)} Views`,
    W - margin,
    metadataY,
    contentWidth * 0.35
  )

  // Divider
  ctx.strokeStyle = '#2f3336'
  ctx.lineWidth = 2 * scale
  ctx.beginPath()
  ctx.moveTo(contentX, metadataY + 42 * scale)
  ctx.lineTo(W - margin, metadataY + 42 * scale)
  ctx.stroke()

  // Engagement row
  const footerY = metadataY + 105 * scale

  ctx.fillStyle = '#71767b'
  ctx.font = `${27 * scale}px Arial`
  ctx.textAlign = 'left'

  ctx.fillText(`♡  ${formatViewCount(tweet.replies)}`, contentX, footerY)
  ctx.fillText(`↻  ${formatViewCount(tweet.reposts)}`, contentX + contentWidth * 0.34, footerY)
  ctx.fillText(`♥  ${formatViewCount(tweet.likes)}`, contentX + contentWidth * 0.68, footerY)
}



    function render() {
      drawFrame()
      animationId = requestAnimationFrame(render)
    }

    // Finish and download the MP4.
    async function finishExport() {
      if (finished) return
      finished = true

      cancelAnimationFrame(animationId)
      video.onended = null
      try {
        setError('Finalizing MP4...')

        videoSource.close()

        if (audioSource) {
          audioSource.close()
        }

        await output.finalize()

        const buffer = target.buffer

        if (!buffer) {
          throw new Error('MP4 output buffer is empty.')
        }

        const mp4Blob = new Blob(
          [buffer],
          { type: 'video/mp4' }
        )

        console.log('FINAL MP4 SIZE:', mp4Blob.size)

        const url = URL.createObjectURL(mp4Blob)
        const link = document.createElement('a')

        link.href = url
        link.download = 'tweetframe-recording.mp4'
        link.click()

        setTimeout(() => URL.revokeObjectURL(url), 1000)

        setError('')
        console.log('MP4 EXPORT FINISHED')
      } catch (err) {
        console.error('MP4 FINALIZATION ERROR:', err)
        setError('MP4 export failed: ' + err.message)
      } finally {
        stream?.getTracks().forEach((track) => track.stop())
        audioStream?.getTracks().forEach((track) => track.stop())
        setExporting(false)
      }
    }

    video.onended = finishExport

    // Start encoding and playback.
    render()

    await output.start()

    setError('Recording and encoding video...')

    await video.play()

    console.log('MEDIABUNNY RECORDING STARTED')

  } catch (err) {
    console.error('EXPORT ERROR:', err)

    cancelAnimationFrame(animationId)
    video.onended = null

    try {
      if (output && output.state === 'started') {
        await output.cancel()
      }
    } catch (cancelError) {
      console.error('OUTPUT CLEANUP ERROR:', cancelError)
    }

    stream?.getTracks().forEach((track) => track.stop())
    audioStream?.getTracks().forEach((track) => track.stop())

    setExporting(false)
    setError(err.message || 'Video export failed.')
  }
}

  // PAGE
  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">𝕏</span>
          <span>TweetFrame</span>
        </div>

        <span className="version">BETA</span>
      </header>

      <section className="workspace">
        <div className="intro">
          <h1>Turn tweets into videos.</h1>
          <p>
            Recreate any X post as a beautiful video.
            Just paste a link to get started.
          </p>
        </div>

        <div className="input-area">
          <label htmlFor="tweet-url">Tweet URL</label>

          <div className="url-input">
            <input
              id="tweet-url"
              type="url"
              placeholder="https://x.com/username/status/..."
              value={tweetUrl}
              onChange={(e) => setTweetUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !loading) {
                  fetchTweet()
                }
              }}
            />

            <button
              disabled={!tweetUrl.trim() || loading}
              onClick={fetchTweet}
            >
              {loading ? 'Fetching...' : 'Generate'}
            </button>
          </div>

          <p className="hint">
            Paste a link to a public X post.
          </p>

          {error && <p className="error">{error}</p>}
        </div>
        <div className="preview-heading">
          <span>PREVIEW</span>

          <label>
            Format{' '}
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
            >
              <option value="9:16">9:16 · Full screen</option>
              <option value="4:5">4:5 · Portrait</option>
              <option value="1:1">1:1 · Square</option>
              <option value="16:9">16:9 · Landscape</option>
            </select>
          </label>
        </div>

        <div
        className="preview"
        style={{
          width: `min(100%, ${Math.round(
            720 * formats[aspectRatio].width / formats[aspectRatio].height
          )}px)`,
          aspectRatio: `${formats[aspectRatio].width} / ${formats[aspectRatio].height}`,
        }}
      >
          {tweet ? (
            <div className="tweet-card">
              <div className="tweet-header">
                {tweet.avatar ? (
                  <img
                    src={tweet.avatar}
                    className="avatar"
                    alt=""
                  />
                ) : (
                  <div className="avatar-placeholder">X</div>
                )}

                <div className="user-details">
                  <strong>{tweet.name}</strong>
                  <span>@{tweet.username}</span>
                </div>

                <span className="x-logo">𝕏</span>
              </div>

              <p className="tweet-text">{tweet.text}</p>

              {tweet.hasVideo ? (
                <video
                  ref={videoRef}
                  crossOrigin="anonymous"
                  key={tweet.video}
                  className="tweet-video"
                  src={tweet.video}
                  poster={tweet.thumbnail || undefined}
                  controls={!exporting}
                  playsInline
                  preload="auto"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const currentVideo = e.currentTarget

                    console.error('VIDEO ERROR DETAILS:', {
                      errorCode: currentVideo.error?.code,
                      errorMessage: currentVideo.error?.message,
                      networkState: currentVideo.networkState,
                      readyState: currentVideo.readyState,
                      currentSource: currentVideo.currentSrc,
                    })
                  }}
                  onLoadedData={() => console.log('VIDEO DATA LOADED')}
                  onCanPlay={() => console.log('VIDEO READY')}
                >
                  Your browser does not support video playback.
                </video>
              ) : (
                <div className="video-placeholder">
                  This post has no supported video attachment.
                </div>
              )}

              <div className="tweet-metadata">
                <span>{formatTweetDate(tweet.date)}</span>
                <span>{formatViewCount(tweet.views)} Views</span>
              </div>

              <div className="tweet-footer">
                <span>♡ {tweet.replies}</span>
                <span>↻ {tweet.reposts}</span>
                <span>♥ {tweet.likes}</span>
              </div>
            </div>
          ) : (
            <div className="tweet-card">
              <div className="tweet-header">
                <div className="avatar-placeholder">X</div>

                <div className="user-details">
                  <strong>Display Name</strong>
                  <span>@username</span>
                </div>

                <span className="x-logo">𝕏</span>
              </div>

              <p className="tweet-text">
                Your original tweet will appear here, together
                with its attached video.
              </p>

              <div className="video-placeholder">
                <span className="play-icon">▶</span>
                <span>Video preview</span>
              </div>
            </div>
          )}
        </div>

        {tweet?.hasVideo && (
          <button
            className="export-button"
            onClick={exportVideo}
            disabled={exporting}
          >
            {exporting ? 'Exporting...' : 'Export video'}
          </button>
        )}

        <div className="bottom-note">
          <span>✦</span> Tweet recreation · MP4 export
        </div>
      </section>
    </main>
  )
}

export default App
