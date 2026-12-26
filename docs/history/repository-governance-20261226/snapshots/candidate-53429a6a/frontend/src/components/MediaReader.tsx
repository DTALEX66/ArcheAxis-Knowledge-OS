import { useEffect, useRef, useState, type CSSProperties } from "react";

// Keep the same native player and controls inside every real source viewport.
// In particular an intrinsic 1080p/4K video must not widen a grid or inspector.
const readerBox: CSSProperties = { minWidth: 0, maxWidth: "100%" };
const playerBox: CSSProperties = { display: "block", width: "100%", minWidth: 0, maxWidth: "100%" };
const videoBox: CSSProperties = { ...playerBox, height: "auto", maxHeight: "60vh", objectFit: "contain" };

export function MediaReader({bytes,mediaType,seek,onDuration}:{bytes:Uint8Array;mediaType:string;seek?:{milliseconds:number;sequence:number};onDuration?:(seconds:number)=>void}) {
  const [url,setUrl]=useState("");
  const [message,setMessage]=useState("");
  const media=useRef<HTMLMediaElement|null>(null);
  // The reader owns the only place that knows the real duration, and the job estimate needs it
  // before anything is executed.
  function reportDuration() {
    const duration=media.current?.duration;
    if(onDuration&&typeof duration==="number"&&Number.isFinite(duration)&&duration>0)onDuration(duration);
  }
  useEffect(()=>{
    const owned=URL.createObjectURL(new Blob([bytes.slice().buffer],{type:mediaType}));
    setUrl(owned);setMessage("");
    return()=>URL.revokeObjectURL(owned);
  },[bytes,mediaType]);
  function locate() {
    if(!seek||!media.current)return;
    const seconds=seek.milliseconds/1000;
    const duration=media.current.duration;
    if(!Number.isFinite(seconds)||seconds<0||!Number.isFinite(duration)||seconds>duration){setMessage("引用时间超出可播放原件范围，未改变播放位置。");return;}
    media.current.currentTime=seconds;media.current.focus();setMessage(`已定位到 ${seconds.toFixed(2)} 秒；点击播放核对原件。`);
  }
  useEffect(()=>{if(media.current&&media.current.readyState>=1){reportDuration();locate();}},[seek,url]);
  const common={src:url,controls:true,preload:"metadata",onLoadedMetadata:()=>{reportDuration();locate();},onError:()=>setMessage("此原件无法由当前播放器解码；原件和识别结果仍保留。")};
  return <section aria-label="媒体原件播放器" style={readerBox}>
    {mediaType.startsWith("video/")?<video {...common} style={videoBox} ref={element=>{media.current=element;}} aria-label="视频原件"/>:<audio {...common} style={playerBox} ref={element=>{media.current=element;}} aria-label="音频原件"/>}
    <p>播放内容来自已核对 SHA 的本地原件；转写结果与原文核验分别记录。播放进度暂不保存；如有独立字幕原件，可按已核对的字幕引文续读。</p>
    {message?<p role="status">{message}</p>:null}
  </section>;
}
