import {useEffect,useState,type CSSProperties} from 'react';
import {xiaoqiImages,xiaoqiStateLabels,type XiaoqiState} from '../companion/xiaoqiAssets';
import type {CharacterPresentation} from '../companion/characterPresentation';
import './XiaoqiAvatar.css';
export type XiaoqiPresentation = CharacterPresentation;

interface XiaoqiAvatarProps {
  state?: XiaoqiState;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onInteract?: () => void;
  presentation?: XiaoqiPresentation;
  statusLabel?: string;
}

/** Static new mascot and actual semantic request state; no voice or 3D implied. */
export function XiaoqiAvatar({state='idle',size='md',className='',onInteract,presentation='avatar',statusLabel}:XiaoqiAvatarProps) {
  const [failed,setFailed]=useState<XiaoqiState|null>(null);
  useEffect(()=>setFailed(previous=>previous===state?previous:null),[state]);
  const src=xiaoqiImages[state];
  const readableState=statusLabel||xiaoqiStateLabels[state];
  const label=`知知：${readableState}`;
  const pixels={sm:48,md:64,lg:96}[size];
  const picture=failed===state?<span role="img" aria-label={`${label}，图像暂不可用`}>{readableState}</span>:
    <img key={state} src={src} alt={onInteract?'':label} width={1254} height={1254} decoding="async" draggable={false} onError={()=>setFailed(state)}/>;
  const style={'--xiaoqi-avatar-size':`${pixels}px`} as CSSProperties;
  const common={className:`xiaoqi-avatar ${className}`,'data-visible-state':state,'data-presentation':presentation,'data-media':'raster-2d-still','data-art':'owner-mascot-v1',style};
  return onInteract?<button {...common} type="button" aria-label={`与知知互动：${readableState}`} onClick={onInteract}>{picture}</button>:<span {...common}>{picture}</span>;
}
