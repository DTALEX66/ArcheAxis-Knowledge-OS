/** Describe one verified JPEG using the already-loaded packaged LM Studio model. */
import {readFileSync} from 'node:fs';

const endpoint = 'ws://127.0.0.1:1234';
const sdkVersion = '2.0.0';
const sdk = new URL('../machine/lmstudio-sdk/node_modules/@lmstudio/sdk/', import.meta.url);

async function describe(request, signal) {
  const model = request.model;
  if (typeof model !== 'string' || !model.trim() || Buffer.byteLength(model) > 256) throw Error('INVALID_MODEL');
  const installed = JSON.parse(readFileSync(new URL('package.json', sdk), 'utf8'));
  if (installed.name !== '@lmstudio/sdk' || installed.version !== sdkVersion) throw Error('SDK_IDENTITY');
  const {LMStudioClient} = await import(new URL('dist/index.mjs', sdk).href);
  const quiet = () => {};
  const client = new LMStudioClient({baseUrl: endpoint, verboseErrorMessages: false,
    logger: {debug: quiet, info: quiet, warn: quiet, error: quiet}});
  const loaded = (await client.llm.listLoaded()).filter(
    row => row.identifier === model && Boolean(row.modelKey));
  if (loaded.length !== 1) return null;
  const image = await client.files.prepareImageBase64('frame.jpg', request.image);
  const result = await loaded[0].respond([{role: 'user', content: request.prompt, images: [image]}],
    {maxTokens: 400, contextOverflowPolicy: 'stopAtLimit', signal});
  if (result.modelInfo.identifier !== model || result.modelInfo.modelKey !== loaded[0].modelKey)
    throw Error('MODEL_IDENTITY');
  const stop = result.stats.stopReason;
  const finish = ['eosFound', 'stopStringFound'].includes(stop) ? 'stop'
    : ['maxPredictedTokensReached', 'contextLengthReached'].includes(stop) ? 'length' : 'error';
  return {description: result.nonReasoningContent,
    actual_model: result.modelInfo.identifier, finish_reason: finish};
}

let output = '';
let code = 1;
try {
  const request = JSON.parse(readFileSync(0, 'utf8'));
  if (!Number.isSafeInteger(request.timeout_ms) || request.timeout_ms < 1 || request.timeout_ms > 60_000
      || typeof request.image !== 'string' || !request.image
      || typeof request.prompt !== 'string' || !request.prompt) throw Error('INVALID_REQUEST');
  const deadline = AbortSignal.timeout(request.timeout_ms);
  // File upload has no AbortSignal option. Terminate even if the provider stalls there.
  const watchdog = setTimeout(() => process.exit(124), request.timeout_ms + 100);
  const parent = process.ppid;
  const parentWatch = setInterval(() => {
    try { process.kill(parent, 0); }
    catch (error) { if (error.code === 'ESRCH') process.exit(124); }
  }, 500);
  try {
    const result = await describe(request, deadline);
    if (deadline.aborted) code = 124;
    else if (result === null) code = 2;
    else {
      output = JSON.stringify(result);
      if (Buffer.byteLength(output) <= 32 * 1024) code = 0;
      else output = '';
    }
  } catch (error) {
    if (deadline.aborted) code = 124;
    else if (error.message === 'MODEL_IDENTITY') code = 3;
  } finally {
    clearTimeout(watchdog);
    clearInterval(parentWatch);
  }
} catch {
  // Provider errors and request material are deliberately omitted from stderr.
}
// The SDK holds WebSockets. Flush the single result and close them with this owned process.
process.stdout.write(output, () => process.exit(code));
