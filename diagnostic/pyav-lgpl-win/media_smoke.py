"""Independent real installed decoder smoke on only project-authored synthetic media.
No Pillow dependency, no voice inference, no arbitrary media, no external ffmpeg."""
from __future__ import annotations
import hashlib, importlib.util, json, sys, wave
from fractions import Fraction
from pathlib import Path
import av

p=Path(sys.argv[1]).resolve()
def digest(path:Path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def require(condition,message):
    if not condition: raise RuntimeError(message)

source=p/"golden-video-anchor.mp4"
audio=p/"golden-audio-anchor.wav"
require(digest(source)=="7ec5d082608cb4fc190b67ca245b8d1d9d1c8d036b9291bd16b89b55abcf2ddb","wrong synthetic video")
require(digest(audio)=="9f0297fb94b378d742772caede9bf5302813775c80ebb1bcead0fee4ec30e9bd","wrong synthetic audio")
spec=importlib.util.spec_from_file_location("candidate_media_decode",p/"media_decode.py")
require(spec is not None and spec.loader is not None,"decoder unavailable")
decoder=importlib.util.module_from_spec(spec);spec.loader.exec_module(decoder)
require(decoder.available() and av.__version__=="18.0.0+aaoslgpl1","wrong decoder")
duration=decoder.duration_ms(str(source))
require(2000<=duration<=4000,"implausible fixture duration")
def pcm(source:Path,name:str,start:int,end:int|None):
    target=p/name
    rec=decoder.extract_window(str(source),str(target),start,end)
    with wave.open(str(target),"rb") as w:
        require((w.getnchannels(),w.getsampwidth(),w.getframerate())==(1,2,16000),"wrong PCM output")
        frames=w.getnframes(); b=w.readframes(frames)
    require(frames>0 and len(b)==frames*2 and rec["decoded_ms"]==int(round(frames/16)),"PCM counts inconsistent")
    require(rec["decoder"]["decoder"]=="pyav","wrong AAOS decoder")
    return {"frames":frames,"decoded_ms":rec["decoded_ms"],"sha256":digest(target)}
wav=pcm(audio,"wav-decoded.wav",0,None); video_audio=pcm(source,"video-decoded.wav",0,None)
window=pcm(source,"bounded-window.wav",1000,2000)
require(video_audio["frames"]>16000 and window["frames"]==16000 and (p/"bounded-window.wav").stat().st_size==32044,"bounded decode failed")
# Physical video decoder and container-owned PTS. Native MJPEG encoder instead
# of the separately held Pillow worker. Does not claim AAOS extract_frame pass.
with av.open(str(source)) as container:
    stream=container.streams.video[0]; audio_stream=container.streams.audio[0]
    codecs={"video":stream.codec_context.name,"audio":audio_stream.codec_context.name}
    container.seek(int(Fraction(1,1)/stream.time_base),stream=stream,backward=True)
    selected=None
    for frame in container.decode(stream):
        if frame.pts is not None and frame.time_base is not None and frame.pts*frame.time_base>=1:
            selected=frame; break
    require(selected is not None,"no timestamped frame after 1s")
    pts_ms=int(round(float(selected.pts*selected.time_base)*1000))
    require(1000<=pts_ms<=1100,"frame PTS outside existing golden range")
    codec=av.CodecContext.create("mjpeg","w")
    codec.width=selected.width;codec.height=selected.height;codec.pix_fmt="yuvj420p";codec.time_base=Fraction(1,25)
    frame=selected.reformat(format="yuvj420p");frame.pts=0;frame.time_base=Fraction(1,25)
    jpeg=b"".join(bytes(x) for x in [*codec.encode(frame),*codec.encode(None)])
    require(jpeg.startswith(b"\xff\xd8") and jpeg.endswith(b"\xff\xd9") and len(jpeg)>50,"native JPEG encode failed")
broken=p/"broken.mp4";broken.write_bytes(b"not a container")
try:
    decoder.duration_ms(str(broken))
except ValueError as e:
    require("cannot open media container" in str(e),"wrong known failure")
else:
    raise RuntimeError("accepted malformed container")
print(json.dumps({"status":"PASS_SELECTED_CODEC_SMOKE","source_sha256":digest(source),
                  "audio_sha256":digest(audio),"actual_codec":codecs,"duration_ms":duration,
                  "wav":wav,"video_audio":video_audio,"bounded_window":window,"first_frame_pts_ms":pts_ms,
                  "native_mjpeg_sha256":hashlib.sha256(jpeg).hexdigest(),"native_mjpeg_bytes":len(jpeg),
                  "corrupt_container_rejected":True,"AAOS_Pillow_extract_frame":"NOT_RUN","ASR":"NOT_RUN"}))
