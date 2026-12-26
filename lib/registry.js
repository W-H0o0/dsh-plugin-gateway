export const ALWAYS_PROTECTED_TOOLS = new Set([
  'pwsh',
  'ops_bash',
  'read',
  'write',
  'edit',
  'glob',
  'grep',
  'run_code',
  'present',
  'todo_write',
  'subagent',
  'memory_search',
  'memory_write',
  'send_meme',
  'save_token_expand',
  'plugin_inspect',
  'plugin_call',
]);

export const isProtectedTool = (name) => {
  const s = String(name || '');
  return ALWAYS_PROTECTED_TOOLS.has(s) || s.startsWith('mcp__') || s.startsWith('schedule_');
};

export function validateManageableTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) {
    return { ok: false, error: 'tools must be a non-empty array of tool names', tools: [] };
  }
  const clean = [];
  const seen = new Set();
  for (const raw of tools) {
    if (typeof raw !== 'string' || !raw.trim()) {
      return { ok: false, error: 'tool name must be a non-empty string', tools: [] };
    }
    const name = raw.trim();
    if (isProtectedTool(name)) {
      return {
        ok: false,
        error: `protected/core/gateway/MCP tool cannot be managed: ${name}`,
        tools: [],
      };
    }
    if (!seen.has(name)) {
      seen.add(name);
      clean.push(name);
    }
  }
  return { ok: true, error: null, tools: clean };
}

const manifests = [
  {
    plugin: 'dsh-prime-memory',
    summary: 'Prime memory capabilities',
    mode: 'on-demand',
    tools: [
      'memory_room_admin',
      'memory_migrate_workspace_identity',
      'conversation_search',
      'memory_read_scene',
      'memory_add',
      'memory_import',
      'memory_delete',
      'memory_update',
      'memory_search_graph',
      'memory_expand_graph_node',
      'memory_reproject',
      'memory_migrate_relation',
      'memory_graph_admin',
      'memory_ruminate',
      'memory_ruminate_cancel',
      'memory_room_review',
      'memory_ruminate_status',
      'memory_receipts',
      'memory_conflicts',
      'memory_conflicts_rejected',
      'memory_resolve_conflict',
      'memory_skill_list',
      'memory_skill_read',
      'memory_skill_pin',
      'memory_skill_archive',
      'memory_slot_list',
      'memory_slot_write',
      'memory_slot_close',
    ],
    readOnlyTools: [
      'memory_room_admin',
      'memory_migrate_workspace_identity',
      'conversation_search',
      'memory_read_scene',
      'memory_search_graph',
      'memory_expand_graph_node',
      'memory_reproject',
      'memory_graph_admin',
      'memory_ruminate_status',
      'memory_receipts',
      'memory_conflicts',
      'memory_conflicts_rejected',
      'memory_skill_list',
      'memory_skill_read',
      'memory_slot_list',
    ],
    source: 'builtin:v1',
  },
  {
    plugin: 'dsh-labnana',
    summary: 'Labnana image generation and account tools',
    mode: 'on-demand',
    tools: [
      'labnana_estimate_credits',
      'labnana_get_subscription',
      'labnana_get_task',
      'labnana_generate_image',
    ],
    readOnlyTools: [
      'labnana_estimate_credits',
      'labnana_get_subscription',
      'labnana_get_task',
    ],
    source: 'builtin:v1',
  },
  {
    plugin: 'dsh-purge-community',
    summary: 'Purge community and redteam tools',
    mode: 'always',
    tools: [
      'purge_status',
      'purge_apply',
      'purge_revert',
      'redteam_engagement_open',
      'redteam_session_bind',
      'redteam_session_info',
      'redteam_preflight',
      'redteam_agent_slot',
      'redteam_asset_add',
      'redteam_asset_link',
      'redteam_asset_query',
      'redteam_asset_get',
      'redteam_asset_stats',
      'redteam_asset_graph',
      'redteam_role_prompt',
      'redteam_roles',
      'redteam_asset_test',
      'redteam_vuln_add',
      'redteam_vuln_query',
      'redteam_vuln_update',
      'redteam_credential_add',
      'redteam_shot_add',
      'redteam_shot_list',
      'redteam_shot_delete',
      'redteam_credential_list',
      'redteam_access_add',
      'redteam_access_list',
      'redteam_role_prompt_reset',
      'redteam_sessions',
      'redteam_webshell_add',
      'redteam_webshell_list',
      'redteam_webshell_update',
      'redteam_tunnel_add',
      'redteam_tunnel_list',
      'redteam_tunnel_update',
      'redteam_session_check',
      'redteam_attack_path',
      'redteam_web_list',
      'redteam_domain_index',
      'redteam_score_list',
      'redteam_score_hit',
      'redteam_score_point_save',
      'redteam_asset_assess',
      'redteam_http_evidence_add',
      'redteam_chain_add',
      'redteam_chain',
      'redteam_attack_file_add',
      'redteam_attack_file_list',
      'redteam_report_targets',
      'redteam_attack_chain',
      'redteam_score_report',
      'redteam_report',
      'redteam_evidence_record',
      'redteam_evidence_verify',
      'redteam_evidence_upgrade',
      'redteam_evidence_list',
      'redteam_unverified_count',
      'redteam_unknown_record',
      'redteam_unknown_resolve',
      'redteam_unknown_list',
      'redteam_poc_search',
      'redteam_poc_get',
      'redteam_poc_add',
      'redteam_poc_list',
      'redteam_poc_update',
      'redteam_poc_use',
      'redteam_asset_timeline',
    ],
    readOnlyTools: [
      'purge_status',
      'redteam_asset_query',
      'redteam_asset_get',
      'redteam_asset_stats',
      'redteam_asset_graph',
      'redteam_roles',
      'redteam_vuln_query',
      'redteam_shot_list',
      'redteam_credential_list',
      'redteam_access_list',
      'redteam_sessions',
      'redteam_webshell_list',
      'redteam_tunnel_list',
      'redteam_session_check',
      'redteam_attack_path',
      'redteam_web_list',
      'redteam_score_list',
      'redteam_attack_file_list',
      'redteam_score_report',
      'redteam_report',
      'redteam_evidence_list',
      'redteam_unverified_count',
      'redteam_unknown_list',
      'redteam_poc_search',
      'redteam_poc_get',
      'redteam_poc_list',
      'redteam_asset_timeline',
    ],
    source: 'builtin:v1',
  },
];

export const BUILTIN_MANIFESTS = manifests.map((m) => ({
  ...m,
  tools: [...m.tools],
  readOnlyTools: [...m.readOnlyTools],
}));

export const PRESETS = {
  'pilot-safe': {
    'dsh-prime-memory': 'on-demand',
    'dsh-labnana': 'on-demand',
    'dsh-purge-community': 'always',
  },
  'chat-slim': {
    'dsh-prime-memory': 'on-demand',
    'dsh-labnana': 'on-demand',
    'dsh-purge-community': 'on-demand',
  },
  'passthrough-all': {
    'dsh-prime-memory': 'always',
    'dsh-labnana': 'always',
    'dsh-purge-community': 'always',
  },
};

const extra = new Map();
const custom = new Map();

export function registerPlugin(manifest) {
  if (!manifest?.plugin) throw new TypeError('manifest.plugin required');
  const checked = validateManageableTools(manifest.tools || []);
  if (!checked.ok) throw new TypeError(checked.error);
  const normalized = {
    plugin: String(manifest.plugin).trim(),
    summary: String(manifest.summary || ''),
    mode: ['always', 'on-demand', 'off'].includes(manifest.mode) ? manifest.mode : 'on-demand',
    tools: checked.tools,
    readOnlyTools: Array.isArray(manifest.readOnlyTools)
      ? manifest.readOnlyTools.filter((t) => checked.tools.includes(t))
      : [],
    writeTools: Array.isArray(manifest.writeTools)
      ? manifest.writeTools.filter((t) => checked.tools.includes(t))
      : [],
    source: manifest.source || 'native',
  };
  extra.set(normalized.plugin, normalized);
  return normalized;
}

export function setCustomManifests(mapOrObj = {}) {
  custom.clear();
  if (!mapOrObj || typeof mapOrObj !== 'object') return;
  const builtinNames = new Set(BUILTIN_MANIFESTS.map((m) => m.plugin));
  for (const [key, entry] of Object.entries(mapOrObj)) {
    const plugin = String(entry?.plugin || key || '').trim();
    if (!plugin || builtinNames.has(plugin) || plugin === 'dsh-plugin-gateway') continue;
    const checked = validateManageableTools(entry?.tools || []);
    if (!checked.ok) continue;
    custom.set(plugin, {
      plugin,
      summary: String(entry?.summary || 'Owner-confirmed managed plugin'),
      mode: ['always', 'on-demand', 'off'].includes(entry?.mode) ? entry.mode : 'on-demand',
      tools: checked.tools,
      readOnlyTools: Array.isArray(entry?.readOnlyTools)
        ? entry.readOnlyTools.filter((t) => checked.tools.includes(t))
        : [],
      writeTools: Array.isArray(entry?.writeTools)
        ? entry.writeTools.filter((t) => checked.tools.includes(t))
        : [],
      source: 'owner-confirmed',
      confirmedAt: entry?.confirmedAt || null,
      evidence: entry?.evidence || 'owner-confirmed',
    });
  }
}

export function getCustomManifests() {
  return Array.from(custom.values()).map((m) => ({
    ...m,
    tools: [...m.tools],
    readOnlyTools: [...m.readOnlyTools],
    writeTools: [...(m.writeTools || [])],
  }));
}

export function listManifests() {
  const merged = new Map();
  for (const m of BUILTIN_MANIFESTS) {
    merged.set(m.plugin, {
      ...m,
      tools: [...m.tools],
      readOnlyTools: [...m.readOnlyTools],
      writeTools: [...(m.writeTools || [])],
    });
  }
  for (const m of extra.values()) {
    merged.set(m.plugin, {
      ...m,
      tools: [...m.tools],
      readOnlyTools: [...m.readOnlyTools],
      writeTools: [...(m.writeTools || [])],
    });
  }
  for (const m of custom.values()) {
    if (!merged.has(m.plugin)) {
      merged.set(m.plugin, {
        ...m,
        tools: [...m.tools],
        readOnlyTools: [...m.readOnlyTools],
        writeTools: [...(m.writeTools || [])],
      });
    }
  }
  return Array.from(merged.values());
}

export function getManifest(plugin) {
  return listManifests().find((m) => m.plugin === plugin);
}

export function resolveAction(plugin, actionId) {
  const m = getManifest(plugin);
  if (!m) return null;
  if (isProtectedTool(actionId)) return null;
  const toolName = m.tools.includes(actionId) ? actionId : null;
  return toolName
    ? {
        manifest: m,
        toolName,
        readOnly: m.readOnlyTools.includes(toolName)
          ? true
          : m.writeTools?.includes(toolName) || m.source === 'builtin:v1'
            ? false
            : null,
      }
    : null;
}

export function isManagedTool(name) {
  if (isProtectedTool(name)) return false;
  return listManifests().some((m) => m.tools.includes(name));
}
