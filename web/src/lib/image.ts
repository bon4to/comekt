/**
 * Artwork comes from the phone (a base64 JPEG or PNG) and from iTunes, whose CDN is is1-ssl … is5-ssl.mzstatic.com.
 * The URL is rebuilt behind a fixed scheme and host, so nothing else, such as a javascript: URL or another site,
 * ever reaches an <img src>.
 */
export function image(url: unknown): string {
  if (typeof url !== 'string') return ''
  const data = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (data) return `data:image/${data[1] === 'png' ? 'png' : 'jpeg'};base64,${data[2]}`
  const itunes = /^https:\/\/is([1-5])-ssl\.mzstatic\.com\/([\w./%+-]+)$/.exec(url)
  if (itunes) return `https://is${'12345'[Number(itunes[1]) - 1]}-ssl.mzstatic.com/${itunes[2]}`
  return ''
}
