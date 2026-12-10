// A video file as the browser plays it: its length (s) and a small picture of its first frame (a JPEG data URL), both
// empty where it can't be played
export function videoInfo(file, width = 160) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file), video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src: url });
    const done = (info) => { URL.revokeObjectURL(url); video.removeAttribute('src'); resolve(info); };
    video.onerror = () => done({ duration: 0, thumb: '' });
    video.onloadeddata = () => { video.currentTime = Math.min(0.1, video.duration / 2); };
    video.onseeked = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.round((width * video.videoHeight) / video.videoWidth) });
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      done({ duration: video.duration, thumb: canvas.toDataURL('image/jpeg', 0.7) });
    };
  });
}
