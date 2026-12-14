// Small changes to the packed FreeLLMAPI. «Claude · Opus» can be answered by `fusion`: several models write and a judge
// joins their answers. FreeLLMAPI lets the person choose a model for the Opus name, but it ignores `fusion` there.
// A real Claude model of the person (its exact id, with their own key) is never replaced.
const MARK = 'function rfFusionName(';
const CHANGES = [
  ['function resolveListedClaudeAlias(model) {\n', `${MARK}model) {
  let m = (model ?? "").trim(), family = classifyClaudeFamily(m);
  return /claude|opus|sonnet|haiku/i.test(m) && !!family && getClaudeModelMap()[family] === FUSION_MODEL_ID
    && !getDb().prepare("SELECT 1 FROM models WHERE model_id = ? AND enabled = 1 LIMIT 1").get(m);
}
function resolveListedClaudeAlias(model) {
  if (rfFusionName(model)) return { kind: "model", modelId: FUSION_MODEL_ID };
`],
  ['let row2 = lookupEnabled(target);', 'let row2 = lookupEnabled(target === FUSION_MODEL_ID ? (model ?? "").trim() : target);'],
  ['routedModel = body.model?.startsWith("claude/") ? body.model.slice(7) : body.model, clientMaxTokens',
    'rfAsked = body.model?.startsWith("claude/") ? body.model.slice(7) : body.model, routedModel = rfFusionName(rfAsked) ? FUSION_MODEL_ID : rfAsked, clientMaxTokens'],
];
export function patchServer(code) {
  if (code.includes(MARK)) return code;
  for (const [from, to] of CHANGES) {
    if (code.split(from).length !== 2) throw new Error(`FreeLLMAPI cambió y este parche ya no encaja: ${from.slice(0, 60)}`);
    code = code.replace(from, () => to);
  }
  return code;
}
