/** User-facing summaries never include endpoints, provider payloads or aggregated attempt logs. */
export function appModelErrorSummary(error: string, chinese = true): string {
  if (/failed to restore a historical session image/i.test(error)) return chinese
    ? "会话历史中的图片无法读取。请在新会话中重发消息，并重新附上仍需使用的图片。"
    : "An image in the conversation history could not be read. Resend your message in a new conversation and attach any images you still need.";
  if (/image payload exceeds the local byte limit at original resolution/i.test(error)) return chinese
    ? "图片无法在保留原分辨率的情况下压到发送上限内。请裁出需要阅读的区域，或提取文字后发送。"
    : "The image could not fit at its original resolution. Crop to the area you need or send the extracted text.";
  if (/serialized model payload exceeds the local byte limit/i.test(error)) return chinese
    ? "请求内容超出发送上限。请缩小本轮图片、减少附件或新开会话后重试。"
    : "The request exceeds the size limit. Resize this turn’s images, reduce attachments, or start a new session.";
  if (/empty response|without a final conclusion/i.test(error)) return chinese
    ? "模型未返回完整回复，可以稍后重试。"
    : "The model did not return a complete reply. Try again later.";
  if (/model_not_found|unknown provider for model|unknown model|model.*(?:not found|does not exist)/i.test(error)) return chinese
    ? "当前模型不可用，请选择其他模型或检查模型配置。" : "This model is unavailable. Select another model or check its configuration.";
  if (/\b401\b|\b403\b|auth_unavailable|api_key_expired|unauthori[sz]ed|invalid.*(?:key|token)|authentication|permission_error/i.test(error)) return chinese
    ? "模型服务认证失败或凭据已过期，请检查模型凭据配置。" : "Model authentication failed or the credential expired. Check the credentials.";
  if (/\b402\b|insufficient|quota exceeded|billing|usage limit|available balance/i.test(error)) return chinese
    ? "模型服务额度不足，请检查账户额度。" : "The model service has insufficient quota. Check the account balance.";
  if (/\b413\b|request entity too large|total tokens of image and text exceed/i.test(error)) return chinese
    ? "请求内容过大（通常由上下文或高分辨率图片引起），已被服务端拒绝。建议新开会话或减少大图后重试。" : "The request payload is too large (often caused by large images or long history). Start a fresh session or reduce large attachments and retry.";
  if (/^\s*(?:52[234])\b|\bError 52[234]\b/i.test(error)) return chinese
    ? "模型网关连接上游服务失败或超时，本次任务未完成。"
    : "The model gateway could not reach the upstream service. This task is incomplete.";
  if (/\b429\b|rate.limit|capacity|overloaded|model_cooldown|prefill_cap_refused/i.test(error)) return chinese
    ? "模型服务暂时繁忙，本次任务未完成。可以稍后重试。" : "The model service is busy. This task is incomplete; try again later.";
  if (/command timed out|tool execution timed out/i.test(error)) return chinese
    ? "工具执行等待超时。继续前请核对操作结果。"
    : "The wait for a tool timed out. Check the operation’s result before continuing.";
  if (/timed? ?out|timeout|fetch failed|connection|socket|econn|enet|ehost|etimedout|terminated|stream.*(?:closed|ended)/i.test(error)) return chinese
    ? "模型连接中断或请求超时，本次任务未完成。" : "The model connection was interrupted or timed out. This task is incomplete.";
  return chinese ? "本次任务未完成，请展开详情查看原因。" : "This task is incomplete. Expand the details to see the reason.";
}
