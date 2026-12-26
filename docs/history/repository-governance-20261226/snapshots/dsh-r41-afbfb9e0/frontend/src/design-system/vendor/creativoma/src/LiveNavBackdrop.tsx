import { useEffect, useId, useLayoutEffect, useState, type ReactNode, type Ref } from 'react'
import { useRefraction } from './hooks/useRefraction'

/** Opt-in only for the selected primary tab. No screen capture or image readback. */
export function LiveNavBackdrop({ enabled, strength, fallback }: {
  enabled: boolean; strength: number; fallback: ReactNode
}) {
  const id = 'aaos-live-refraction-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    if (!enabled || !window.matchMedia || !window.ResizeObserver || !window.CSS ||
        !/Chrome\/\d+/.test(navigator.userAgent) ||
        !CSS.supports('backdrop-filter', 'url(#aaos-live-refraction-probe)')) {
      setAllowed(false)
      return
    }
    const preferences = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-reduced-motion: reduce)')
    const update = () => setAllowed(!preferences.matches)
    update()
    preferences.addEventListener('change', update)
    return () => preferences.removeEventListener('change', update)
  }, [enabled])
  const { ref, lens } = useRefraction(Math.max(0, Math.min(1, strength)), enabled && allowed && strength > 0)
  const active = Boolean(enabled && allowed && lens && strength > 0)
  useLayoutEffect(() => {
    const host = ref.current?.parentElement
    if (!active || !host) return
    host.setAttribute('data-live-backdrop', 'creativoma')
    return () => host.removeAttribute('data-live-backdrop')
  }, [active, ref])
  return <>
    {active && lens && <svg aria-hidden="true" focusable="false" width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }}>
      <filter id={id} x={0} y={0} width={lens.width} height={lens.height}
        filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
        <feImage x={0} y={0} width={lens.width} height={lens.height}
          href={lens.href} preserveAspectRatio="none" result="aaos-rim-map"/>
        <feDisplacementMap in="SourceGraphic" in2="aaos-rim-map" scale={lens.scale}
          xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>}
    <span ref={ref as Ref<HTMLSpanElement>} aria-hidden="true" style={{
      position: 'absolute', inset: 0, display: 'block', borderRadius: 'inherit',
      pointerEvents: 'none', visibility: active ? 'visible' : 'hidden',
      backdropFilter: active ? 'url(#' + id + ') blur(var(--aaos-live-blur, 1px))' : undefined
    }}/>
    {!active && fallback}
  </>
}
