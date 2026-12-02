/**
 * Upload formats the backend media policy (media-v4-broad-formats) proves and accepts.
 * Keep public copy and the file picker in step with this list.
 */
export const UPLOAD_ACCEPT = [
  ".mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.webm,.mka,.aiff,.aif,.3gp",
  ".mp4,.mov,.m4v,.mkv",
  "audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska,video/3gpp",
].join(",");

export const AUDIO_FORMATS_LABEL =
  "MP3, M4A/AAC, WAV, FLAC, OGG, Opus (WhatsApp voice notes), WebM audio and AIFF";
export const VIDEO_FORMATS_LABEL = "MP4, MOV, M4V, WebM, MKV and 3GP";
export const SHORT_FORMATS_LABEL =
  "MP3, M4A, WAV, FLAC, OGG/Opus, MP4, MOV, WebM or MKV";
