export function mediaKind(path: string) {
  if (/\.(mp4|webm|mov|ogv)$/i.test(path)) return "video";

  if (/\.(mp3|wav|ogg|flac|m4a)$/i.test(path)) return "audio";

  if (/\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(path)) return "img";

  return null;
}
