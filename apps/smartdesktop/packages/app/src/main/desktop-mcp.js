// SmartDesktop's own tools for the chat's AI (the user's choice, 2026-11-26: the chat starts the
// family's apps itself, rather than asking the user to): an MCP server of one stateless request at a
// time, JSON responses, on the hub's port (`/mcp`, its token), as the apps' servers are. Written by
// hand, as it's small: initialize, tools/list and tools/call. No Electron here, so it can be tested.
//
// `tools`: [{ name, description, inputSchema, run(args, caller) }]. `caller`: what the request's
// headers say (the chat it's for, `x-smartdesktop-chat`).

const PROTOCOL = '2025-06-18';

export async function answerMcp(message, { tools, caller = {}, version = '0.0.0' }) {
  if (Array.isArray(message)) {
    const answers = (await Promise.all(message.map((one) => answerMcp(one, { tools, caller, version })))).filter(Boolean);
    return answers.length ? answers : null;
  }
  const { id, method, params = {} } = message ?? {};
  // A notification (no id) needs no answer.
  if (id === undefined || id === null) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  if (method === 'initialize') {
    return ok({ protocolVersion: params.protocolVersion ?? PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'smartdesktop', version } });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (method === 'tools/call') {
    const tool = tools.find((one) => one.name === params.name);
    if (!tool) return fail(-32602, `No tool called ${params.name}`);
    try {
      const value = await tool.run(params.arguments ?? {}, caller);
      return ok({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });
    } catch (error) {
      return ok({ content: [{ type: 'text', text: error.message }], isError: true });
    }
  }
  return fail(-32601, `Not supported: ${method}`);
}
