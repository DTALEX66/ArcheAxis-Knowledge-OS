/** The owner-selected AAOS mascot v1, 2026-12-25. The previous nine ASTRYN
 * stills remain in their original provenance/archive; none are active artwork.
 * The new approved main image is one still. Real request state is conveyed
 * by labels, not invented animation or a guessed six-to-nine expression map. */
import mascot from '../assets/sideglass/qi-mascot-v1.png';
export const xiaoqiImages = {idle:mascot,listening:mascot,thinking:mascot,speaking:mascot,interrupted:mascot,
  awaiting_approval:mascot,executing:mascot,completed:mascot,failed:mascot} as const;
export type XiaoqiState = keyof typeof xiaoqiImages;
export const xiaoqiStateLabels: Record<XiaoqiState, string> = {
  idle: '待命', listening: '聆听', thinking: '思考中', speaking: '表达中',
  interrupted: '已中断', awaiting_approval: '等待确认', executing: '执行中',
  completed: '已完成', failed: '失败',
};
