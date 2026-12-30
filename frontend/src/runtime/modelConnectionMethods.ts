/** Connection selection is not provider qualification. Unsupported modes cannot
 * construct a runnable profile, accept secrets, or start an external process. */
export const modelConnectionMethods = [
 {id:"api",label:"API Key / 官方 Token",status:"可配置",description:"使用服务正式接口允许的凭证。按协议匹配鉴权方式，保存后单独检测；不等于已连接。"},
 {id:"account",label:"官方账号授权",status:"待适配",description:"需要供应商公开允许的 OAuth、设备授权等正式流程；当前没有产品注册和受控刷新适配，不提供登录或凭证输入。"},
 {id:"subscription",label:"订阅授权接口",status:"待适配",description:"仅支持厂商明确允许第三方产品使用的订阅接口。消费端会员、登录态或免费额度本身不是 API 授权。"},
 {id:"local_service",label:"本机 / 自建服务",status:"可配置",description:"由用户部署或选择已获准的服务，填写协议和地址。传输地址不是实际推理位置的证明。"},
 {id:"official_cli",label:"官方 CLI",status:"待适配",description:"仅接入允许程序调用且有明确权限边界的官方 CLI；未接入前不启动进程、不读取其他程序的登录状态，也不将 Agent 当作通用模型代理。"},
] as const;
export type ModelConnectionMethod = typeof modelConnectionMethods[number]["id"];
export const isConfigurableMethod=(method:ModelConnectionMethod):boolean=>method==="api"||method==="local_service";
export const connectionMethodReferences = {
 account:[
  {label:"Claude Platform OAuth（需正式产品注册）",url:"https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview"},
  {label:"Gemini CLI 授权与用途限制",url:"https://geminicli.com/docs/resources/tos-privacy/"},
 ],
 subscription:[
  {label:"Claude Linked billing（独立 API 计费资格）",url:"https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing"},
  {label:"Gemini CLI 额度与订阅适用范围",url:"https://geminicli.com/docs/resources/quota-and-pricing/"},
 ],
 official_cli:[
  {label:"OpenAI API 官方 CLI / SDK",url:"https://developers.openai.com/api/docs/libraries"},
  {label:"Gemini 官方 CLI 迁移与 API CLI",url:"https://geminicli.com/"},
  {label:"Claude 平台官方 CLI 鉴权",url:"https://platform.claude.com/docs/en/manage-claude/authentication"},
 ],
} as const;
