import { buildFeedbackRecord } from "./feedback-service.js";

function getCorsOrigin(requestOrigin, allowedOrigin) {
  if (!allowedOrigin) {
    return "*";
  }

  return requestOrigin === allowedOrigin ? allowedOrigin : "null";
}

function jsonResponse(statusCode, payload, options = {}) {
  const { requestOrigin = "", allowedOrigin = "" } = options;
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": getCorsOrigin(requestOrigin, allowedOrigin),
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type,authorization,x-vapi-secret",
    },
    body: JSON.stringify(payload),
  };
}

async function readJsonBody(request, { maxBytes = 1024 * 1024 } = {}) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error("Request body too large");
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sendNodeResponse(response, result) {
  response.writeHead(result.statusCode, result.headers);
  response.end(result.body);
}

function isProtectedRoute(request) {
  return (
    request.method === "POST" &&
    (request.url === "/api/vapi/server" || request.url?.startsWith("/api/tools/"))
  );
}

function isAuthorized(request, serverAuthToken) {
  if (!serverAuthToken) {
    return true;
  }

  const headerSecret = request.headers["x-vapi-secret"];
  const authHeader = request.headers.authorization ?? "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  return headerSecret === serverAuthToken || bearerToken === serverAuthToken;
}

export function createApp({
  publicConfig,
  feedbackRepository,
  knowledgeService,
  zoutiKnowledgeService,
  webSearchService,
  authConfig = {},
  logger = console,
}) {
  const allowedOrigin = authConfig.allowedOrigin || "";
  const serverAuthToken = authConfig.serverAuthToken || "";

  function respondJson(response, request, statusCode, payload) {
    return sendNodeResponse(
      response,
      jsonResponse(statusCode, payload, {
        requestOrigin: request.headers.origin ?? "",
        allowedOrigin,
      }),
    );
  }

  async function handleSaveTesterFeedback(payload, context = {}) {
    const record = buildFeedbackRecord({
      ...payload,
      callId: payload.callId ?? context.callId ?? null,
    });
    const savedRecord = await feedbackRepository.save(record);
    return {
      ok: true,
      persisted: savedRecord?.persisted !== false,
      feedback: savedRecord,
      ...(savedRecord?.persisted === false
        ? { warning: "Feedback stored in volatile fallback storage only." }
        : {}),
    };
  }

  async function dispatchToolCall(toolName, payload, context = {}) {
    switch (toolName) {
      case "save_tester_feedback":
        return handleSaveTesterFeedback(payload, context);
      case "query_local_knowledge":
        return knowledgeService.answer(payload.query ?? "");
      case "query_zouti_knowledge":
        return zoutiKnowledgeService.search(payload.query ?? "");
      case "search_web":
        return webSearchService.search(payload.query ?? "");
      default:
        throw new Error(`Unsupported tool: ${toolName}`);
    }
  }

  return async function app(request, response) {
    if (request.method === "OPTIONS") {
      return respondJson(response, request, 204, {});
    }

    if (isProtectedRoute(request) && !isAuthorized(request, serverAuthToken)) {
      return respondJson(response, request, 401, { ok: false, error: "Unauthorized" });
    }

    if (request.method === "GET" && request.url === "/api/config") {
      return respondJson(response, request, 200, publicConfig);
    }

    if (request.method === "POST" && request.url === "/api/tools/save-tester-feedback") {
      try {
        const payload = await readJsonBody(request);
        const result = await handleSaveTesterFeedback(payload);
        return respondJson(response, request, 200, result);
      } catch (error) {
        logger.error?.("save_tester_feedback failed", error);
        return respondJson(response, request, 400, {
          ok: false,
          error: error.message ?? "Invalid feedback payload",
          persisted: false,
          feedback: error.fallbackRecord ?? null,
        });
      }
    }

    if (request.method === "POST" && request.url === "/api/tools/query-local-knowledge") {
      try {
        const payload = await readJsonBody(request);
        const result = await knowledgeService.answer(payload.query ?? "");
        return respondJson(response, request, 200, result);
      } catch (error) {
        logger.error?.("query_local_knowledge failed", error);
        return respondJson(response, request, 500, {
          error: error.message ?? "Knowledge lookup failed",
        });
      }
    }

    if (request.method === "POST" && request.url === "/api/tools/query-zouti-knowledge") {
      try {
        const payload = await readJsonBody(request);
        const result = await dispatchToolCall("query_zouti_knowledge", payload);
        return respondJson(response, request, 200, result);
      } catch (error) {
        logger.error?.("query_zouti_knowledge failed", error);
        return respondJson(response, request, 500, {
          error: error.message ?? "ZOUTI knowledge lookup failed",
        });
      }
    }

    if (request.method === "POST" && request.url === "/api/tools/search-web") {
      try {
        const payload = await readJsonBody(request);
        const result = await dispatchToolCall("search_web", payload);
        return respondJson(response, request, 200, result);
      } catch (error) {
        logger.error?.("search_web failed", error);
        return respondJson(response, request, 500, { error: error.message ?? "Web search failed" });
      }
    }

    if (request.method === "POST" && request.url === "/api/vapi/server") {
      try {
        const payload = await readJsonBody(request);
        const toolCalls = payload?.message?.toolCallList ?? payload?.message?.toolCalls ?? [];
        const results = [];
        const callId = payload?.message?.call?.id ?? payload?.call?.id ?? null;

        for (const toolCall of toolCalls) {
          const toolName = toolCall?.name ?? toolCall?.function?.name;
          const toolArgs = toolCall?.arguments ?? toolCall?.function?.arguments ?? {};
          const toolResult = await dispatchToolCall(toolName, toolArgs, { callId });
          results.push({
            toolCallId: toolCall?.id ?? toolCall?.toolCallId ?? toolName,
            result: JSON.stringify(toolResult),
          });
        }

        return respondJson(response, request, 200, { results });
      } catch (error) {
        logger.error?.("vapi server dispatch failed", error);
        return respondJson(response, request, 500, {
          ok: false,
          error: error.message ?? "Vapi server dispatch failed",
        });
      }
    }

    return respondJson(response, request, 404, { error: "Not found" });
  };
}
