/** Every post goes out with its video: scheduling and publishing refuse a post without one. */
export const POST_VIDEO_REQUIRED =
  'Add a video to this post before scheduling or publishing it.'

/** Whether a media file name is a video. */
export const isVideoName = (name: string): boolean => /\.(mp4|webm|mov)$/i.test(name)

/** Whether a post lists at least one video in its media. */
export function hasPostVideo(props: { media: readonly string[] }): boolean {
  return props.media.some(isVideoName)
}
