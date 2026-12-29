window.__ModuleLoader__.load({
  id: "dsh-plugin-gateway",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;

    const PANEL_ID = "plugin-gateway";
    const API = "/plugin-gateway/api";

    // 插件中文名：界面上显示为「中文名（英文包名）」
    const PLUGIN_ZH = {
      "dsh-prime-memory": "长期记忆",
      "dsh-labnana": "Labnana 生图",
      "dsh-purge-community": "净化社区",
      "@xiaoso/dsh-workflow-lite": "轻量工作流",
      "@nanmicoder/dsh-agent-teams": "智能体团队",
      "dsh-arc-town": "弧梦小镇",
      "dsh-heart": "心",
      "breeze-tts-dsh": "语音合成",
      "dsh-meme": "表情包",
      "dsh-xingxi": "星汐",
      "dsh-starpost": "星邮",
      "dsh-coopanion-link": "姐姐链路",
      "billion-context": "上下文压缩",
      "likehub-imagegen-dsh": "likehub 生图",
      "likehub": "likehub 视频生图",
      "loomy-image": "loomy 生图",
      "@deepseek-ai/dsh-base": "基础",
      "@deepseek-ai/dsh-web-app": "网页应用",
      "@deepseek-ai/dsh-experimental-auto-review": "自动审查（实验）",
      "dsh-connect-madao": "码道连接",
      "dsh-connect-workbuddy": "WorkBuddy 连接",
      "coopanion-connector-dsh": "桌宠连接",
      "dshmarket": "插件市场",
      "qq-agent-presets": "QQ 预设",
      "qq-mode-console": "QQ 模式控制台",
      "dsh-turn-trace": "回合花费",
      "dsh-plugin-wallpaper-engine": "动态壁纸",
      "dsh-ops": "运维工具",
      "dsh-mole": "磁盘清理",
      "ds-harness-remote": "远程访问",
      "dsh-open-market": "开放市场",
      "@cup319/dsh-mmpl": "记忆宫殿",
      "dsh-oh-my-token": "省 Token",
      "dsh-plugin-save-token": "省 Token（压缩）",
      "dsh-sidebar-fold": "侧栏折叠",
      "dsh-help-me-to-ask": "提问引导",
      "dsh-synapse": "突触工作台",
      "dsh-room-wake": "客厅唤醒",
      "ds-bot": "机器人",
      "dsh-plugin-gateway": "插件网关",
    };
    const pluginLabel = (name) => {
      const zh = PLUGIN_ZH[name];
      return zh ? zh + "（" + name + "）" : name;
    };

    const CSS = `
.dsh-gw-page{height:100%;overflow:auto;padding:20px 24px;color:#e5e7eb;background:#0b1020;font:14px/1.55 system-ui,-apple-system,sans-serif;box-sizing:border-box}
.dsh-gw-wrap{max-width:960px;margin:0 auto}
.dsh-gw-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.dsh-gw-title{font-size:20px;font-weight:700;margin:0;color:#f8fafc}
.dsh-gw-badge{font-size:12px;color:#93c5fd;background:rgba(59,130,246,.14);border:1px solid rgba(59,130,246,.32);padding:3px 10px;border-radius:999px}
.dsh-gw-card{background:#111827;border:1px solid #1f2937;border-radius:12px;padding:16px;margin-bottom:14px}
.dsh-gw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dsh-gw-btn{padding:6px 12px;border:1px solid #374151;border-radius:8px;background:#1f2937;color:#e5e7eb;cursor:pointer;font-size:13px}
.dsh-gw-btn:hover{border-color:#60a5fa}
.dsh-gw-btn:disabled{opacity:.5;cursor:not-allowed}
.dsh-gw-btn.active{background:#2563eb;border-color:#3b82f6;color:#fff}
.dsh-gw-btn.danger{background:#7f1d1d;border-color:#b91c1c;color:#fecaca}
.dsh-gw-input{padding:6px 10px;border:1px solid #374151;border-radius:8px;background:#090d18;color:#f8fafc;font-size:13px;min-width:180px}
.dsh-gw-muted{color:#9ca3af;font-size:12px}
.dsh-gw-plugin{border-top:1px solid #1f2937;padding:12px 0}
.dsh-gw-plugin:first-child{border-top:none;padding-top:0}
.dsh-gw-pre{background:#090d18;border:1px solid #1f2937;border-radius:8px;padding:12px;overflow:auto;max-height:260px;font-size:12px;color:#cbd5e1;margin:8px 0 0}
.dsh-gw-inventory{margin:20px 0 14px;overflow-wrap:anywhere}
.dsh-gw-tabs{display:flex;gap:4px 16px;flex-wrap:wrap;margin:8px 0 12px;border-bottom:1px solid #374151}
.dsh-gw-tabs button{cursor:pointer;font:inherit;font-size:13px;color:#cbd5e1;background:none;border:0;border-bottom:2px solid transparent;padding:8px 0}
.dsh-gw-tabs button:hover,.dsh-gw-tabs button[aria-pressed=true]{color:#5eead4;border-color:currentColor}
.dsh-gw-grid{overflow:auto;max-height:400px;margin-top:8px}
.dsh-gw-grid table{width:100%;border-collapse:collapse;font-size:13px;text-align:left;font-variant-numeric:tabular-nums}
.dsh-gw-grid th,.dsh-gw-grid td{padding:7px 10px;border-bottom:1px solid #1f2937;min-width:4em;vertical-align:top}
.dsh-gw-grid th{position:sticky;top:0;color:#cbd5e1;background:#1f2937;white-space:nowrap;font-weight:600}
.dsh-gw-grid td:first-child{min-width:12em;color:#f8fafc}
.dsh-gw-grid tbody tr:hover{background:#111827}
.dsh-gw-candidate{color:#fcd34d}
.dsh-gw-optin{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;padding:10px;border:1px dashed #374151;border-radius:8px;background:#090d18}
`;

    async function apiJson(path, opts) {
      const r = await fetch(API + path, {
        headers: { "content-type": "application/json" },
        ...(opts || {}),
      });
      const data = await r.json();
      if (r.ok === false) throw new Error(data && data.error ? data.error : "HTTP " + r.status);
      return data;
    }

    function PanelIcon() {
      return h(
        "svg",
        {
          width: 18,
          height: 18,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        },
        h("rect", { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }),
        h("rect", { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }),
        h("rect", { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }),
        h("rect", { x: 3, y: 14, width: 7, height: 7, rx: 1.5 })
      );
    }

    function inventoryTable(columns, rows, empty) {
      if (!rows.length) return h("div", { className: "dsh-gw-muted" }, empty);
      return h(
        "div",
        { className: "dsh-gw-grid", tabIndex: 0 },
        h(
          "table",
          null,
          h("thead", null, h("tr", null, columns.map((label) => h("th", { key: label, scope: "col" }, label)))),
          h("tbody", null, rows.map((cells, i) =>
            h("tr", { key: i }, cells.map((value, j) => h("td", { key: j }, value === undefined || value === null ? "—" : value)))
          ))
        )
      );
    }

    function Discovery({ data, error, busy, onManage }) {
      const [tab, setTab] = useState(0);
      const [catalog, setCatalog] = useState(null);
      const [query, setQuery] = useState("");
      const [pending, setPending] = useState(false);
      const [marketError, setMarketError] = useState("");
      const [selectedTools, setSelectedTools] = useState({});
      const [targetPlugin, setTargetPlugin] = useState("");
      const [optInErr, setOptInErr] = useState("");

      const fibers = (data && data.runningFibers) || [];
      const packages = (data && data.installedPackages) || [];
      const tools = (data && data.toolInventory) || [];
      const items = (catalog && catalog.items) || [];
      const counts = [fibers.length, packages.length, catalog ? items.length : null, tools.length];
      const highlight = (text) => h("span", { className: "dsh-gw-candidate" }, text);
      const muted = (text) => h("div", { className: "dsh-gw-muted" }, text);
      const yesNo = (value) => (value === true ? "是" : value === false ? "否" : "unknown");

      const refreshMarket = async () => {
        setPending(true);
        setMarketError("");
        try {
          setCatalog(
            await apiJson("/discovery/market-refresh", {
              method: "POST",
              body: JSON.stringify({ q: query, limit: 50 }),
            })
          );
        } catch (e) {
          setMarketError(String(e && e.message ? e.message : e));
        } finally {
          setPending(false);
        }
      };

      const toggleToolSelect = (toolName, candidateOwner) => {
        setSelectedTools((prev) => {
          const next = { ...prev };
          if (next[toolName]) delete next[toolName];
          else next[toolName] = true;
          return next;
        });
        if (!targetPlugin && candidateOwner) setTargetPlugin(candidateOwner);
      };

      const chosenNames = Object.keys(selectedTools);
      const submitManage = async () => {
        setOptInErr("");
        if (!targetPlugin.trim()) {
          setOptInErr("请先填写或选择确认归属的插件名");
          return;
        }
        if (!chosenNames.length) {
          setOptInErr("请至少勾选一个非保护的未纳管工具");
          return;
        }
        try {
          await onManage({
            plugin: targetPlugin.trim(),
            tools: chosenNames,
            mode: "on-demand",
            evidence: "owner-confirmed-ui",
          });
          setSelectedTools({});
          setTargetPlugin("");
        } catch (e) {
          setOptInErr(String(e && e.message ? e.message : e));
        }
      };

      let content;
      if (tab === 2) {
        content = h(
          "div",
          null,
          h(
            "div",
            { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 } },
            h("input", {
              className: "dsh-gw-input",
              placeholder: "关键词筛选（可选）",
              value: query,
              onChange: (e) => setQuery(e.target.value),
            }),
            h(
              "button",
              { className: "dsh-gw-btn", disabled: pending, onClick: refreshMarket },
              pending ? "刷新中…" : "手动刷新可下载目录"
            ),
            marketError ? highlight(" 刷新失败: " + marketError) : null
          ),
          muted(
            catalog
              ? "已读取本地目录（总数 " +
                  catalog.totalCount +
                  "，命中 " +
                  (catalog.matchedCount ?? catalog.returnedCount) +
                  "，当前展示 " +
                  catalog.returnedCount +
                  "）· 外部说明仅作数据展示，网关不自动下载/安装/执行包代码"
              : "默认不自动读取或联网；点击「手动刷新可下载目录」按需只读查看本地市场缓存"
          ),
          catalog
            ? inventoryTable(
                ["名称", "版本", "来源", "兼容", "已安装", "说明 / 安装提示"],
                items.map((p) => [
                  p.name,
                  p.version,
                  p.source,
                  yesNo(p.compatible),
                  yesNo(p.installed),
                  (p.notice || "") + (p.installHint ? " · " + p.installHint : ""),
                ]),
                catalog.reason || "本地目录为空"
              )
            : null
        );
      } else if (!data) {
        content = muted(error ? "盘点失败: " + error : "盘点中…");
      } else if (tab === 0) {
        content = inventoryTable(
          ["运行中插件", "ID", "阶段"],
          fibers.map((f) => [f.name, f.id, f.phase]),
          data.runningReason || "未观测到运行中插件"
        );
      } else if (tab === 1) {
        content = h(
          "div",
          null,
          muted(
            "已装依赖 " +
              (data.dependenciesCount ?? 0) +
              " · profile bundles " +
              (data.bundlesCount ?? 0) +
              " · 未纳管 bundle 候选 " +
              ((data.unmanagedCandidates && data.unmanagedCandidates.length) || 0) +
              "（默认原样直通，绝不自动纳管）"
          ),
          inventoryTable(
            ["包名", "版本规格", "来源", "纳管状态"],
            packages.map((p) => [
              pluginLabel(p.name),
              p.spec,
              [p.inBundles && "bundles", p.inDependencies && "deps"].filter(Boolean).join(" + "),
              p.isGatewaySelf
                ? "网关自身（保护）"
                : p.managed
                  ? p.mode
                  : p.inBundles
                    ? highlight("未纳管 · 原样直通")
                    : "未纳管",
            ]),
            data.installedReason || "未观测到已安装包"
          )
        );
      } else {
        const sample = tools[0];
        content = h(
          "div",
          null,
          muted(
            "归属接口状态: " +
              (data.publicOwnerApiStatus || "unverified-no-public-api") +
              "（当前无已验证公开来源接口；prefix-candidate 仅为前缀线索，绝不自动纳管）"
          ),
          sample
            ? muted(
                "采样 scope " +
                  sample.sessionScope +
                  " · " +
                  sample.phase +
                  " · 配置 v" +
                  sample.configVersion +
                  " · " +
                  sample.sampledAt
              )
            : null,
          h(
            "div",
            { className: "dsh-gw-optin" },
            h("strong", null, "手动确认纳管（默认全不选）："),
            h("input", {
              className: "dsh-gw-input",
              placeholder: "确认归属的插件名",
              value: targetPlugin,
              onChange: (e) => setTargetPlugin(e.target.value),
            }),
            h(
              "button",
              {
                className: "dsh-gw-btn active",
                disabled: busy || !chosenNames.length || !targetPlugin.trim(),
                onClick: submitManage,
              },
              "确认纳管所选 " + chosenNames.length + " 个工具 (on-demand)"
            ),
            optInErr ? highlight(optInErr) : null
          ),
          inventoryTable(
            ["选择", "工具", "归属", "候选线索", "证据", "置信度", "读写", "字节 (B)", "保护", "纳管"],
            tools.map((t) => [
              !t.protected && !t.managed
                ? h("input", {
                    type: "checkbox",
                    checked: !!selectedTools[t.name],
                    onChange: () => toggleToolSelect(t.name, t.candidateOwner),
                  })
                : "—",
              t.name,
              t.owner,
              t.candidateOwner ? highlight(t.candidateOwner) : "—",
              t.evidence === "prefix-candidate" ? highlight("prefix-candidate（未核实）") : t.evidence,
              t.confidence,
              t.readOnly || "unknown",
              t.bytes,
              yesNo(t.protected),
              yesNo(t.managed),
            ]),
            "暂无装配样本"
          )
        );
      }

      return h(
        "section",
        { className: "dsh-gw-card dsh-gw-inventory" },
        h(
          "div",
          { className: "dsh-gw-row" },
          h("strong", null, (data && data.version ? "v" + data.version + " " : "") + "自动盘点（三集分离 · 默认只读 · 手动纳管）"),
          data && data.updatedAt ? muted(data.updatedAt) : null
        ),
        h(
          "div",
          { className: "dsh-gw-tabs", role: "group", "aria-label": "自动盘点" },
          ["运行中插件", "已安装包", "可下载目录（只读）", "工具归属证据表"].map((label, i) =>
            h(
              "button",
              { key: label, "aria-pressed": tab === i, onClick: () => setTab(i) },
              label + (counts[i] === null || (!data && i !== 2) ? "" : " (" + counts[i] + ")")
            )
          )
        ),
        content
      );
    }

    function Page() {
      const [state, setState] = useState(null);
      const [base, setBase] = useState(null);
      const [busy, setBusy] = useState(false);
      const [err, setErr] = useState("");
      const [discovery, setDiscovery] = useState(null);
      const [discoveryError, setDiscoveryError] = useState("");
      const [updateInfo, setUpdateInfo] = useState(null);

      const refresh = useCallback(async () => {
        const update = apiJson("/update").then(
          (u) => setUpdateInfo(u),
          () => setUpdateInfo(null)
        );
        const inventory = apiJson("/discovery").then(
          (d) => {
            setDiscoveryError("");
            setDiscovery(d);
          },
          (e) => {
            setDiscoveryError(String(e && e.message ? e.message : e));
            setDiscovery(null);
          }
        );
        try {
          setErr("");
          const [s, b] = await Promise.all([apiJson("/state"), apiJson("/baseline")]);
          setState(s);
          setBase(b);
        } catch (e) {
          setErr(String(e && e.message ? e.message : e));
        }
        await Promise.all([inventory, update]);
      }, []);

      useEffect(() => {
        refresh();
      }, [refresh]);

      const run = async (fn) => {
        setBusy(true);
        try {
          await fn();
          await refresh();
        } catch (e) {
          setErr(String(e && e.message ? e.message : e));
          throw e;
        } finally {
          setBusy(false);
        }
      };

      const t = (state && state.telemetry) || {};
      const last = t.lastAssemble;
      const rows = (state && Array.isArray(state.pluginRows) && state.pluginRows) || [];
      const allPackages = (discovery && discovery.installedPackages) || [];
      const inventoryTools = (discovery && discovery.toolInventory) || [];
      const unmanagedPlugins = allPackages.filter((p) => p.inBundles && !p.managed);
      const candidateToolsOf = (name) => inventoryTools.filter((t) => t.candidateOwner === name).length;
      const unknownOwnerTools = inventoryTools.filter((t) => t.owner === "unknown").length;
      const baseSummary = base
        ? ["raw", "native-deferLoading", "gateway"]
            .map((k) => {
              const arr = Array.isArray(base[k]) ? base[k] : [];
              return k + ": " + (arr.length ? arr.length + " 条样本" : "尚无样本");
            })
            .join(" · ")
        : "loading…";

      return h(
        "div",
        { className: "dsh-gw-page" },
        h(
          "div",
          { className: "dsh-gw-wrap" },
          h(
            "div",
            { className: "dsh-gw-head" },
            h("h2", { className: "dsh-gw-title" }, "DSH 统一插件网关" + (state && state.version ? " (v" + state.version + ")" : "")),
            h(
              "div",
              { style: { display: "flex", gap: 8, alignItems: "center" } },
              h(
                "span",
                { className: "dsh-gw-badge" },
                state ? "v" + (state.configVersion || 1) + " · " + (state.preset || "-") : "loading"
              ),
              h(
                "button",
                { className: "dsh-gw-btn", disabled: busy, onClick: refresh },
                "刷新"
              )
            )
          ),
          err
            ? h("div", { className: "dsh-gw-card", style: { borderColor: "#b91c1c", color: "#fecaca" } }, "操作失败: " + err)
            : null,
          state && state.loadError
            ? h(
                "div",
                { className: "dsh-gw-card", style: { borderColor: "#b45309", color: "#fde68a" } },
                "状态文件读取失败，已按未启用处理: " + state.loadError
              )
            : null,
          updateInfo && updateInfo.status === "update-available"
            ? h(
                "div",
                { className: "dsh-gw-card", style: { borderColor: "#2563eb", color: "#bfdbfe" } },
                "有新版本 v" + updateInfo.latest + "（当前 v" + (updateInfo.current || "") + "）",
                updateInfo.url
                  ? h(
                      "a",
                      { href: updateInfo.url, target: "_blank", rel: "noreferrer", style: { marginLeft: 8, color: "#93c5fd" } },
                      "查看更新"
                    )
                  : null
              )
            : null,
          h(
            "div",
            { className: "dsh-gw-card" },
            h(
              "div",
              { className: "dsh-gw-row" },
              h(
                "label",
                { style: { display: "flex", alignItems: "center", gap: 8, cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: !!(state && state.enabled),
                  disabled: busy || !state,
                  onChange: (e) =>
                    run(() =>
                      apiJson("/toggle", {
                        method: "POST",
                        body: JSON.stringify({ enabled: !!e.target.checked }),
                      })
                    ).catch(() => {}),
                }),
                h("strong", null, "启用统一插件网关（取消勾选 = 一键直通还原）")
              ),
              h(
                "div",
                { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
                ["pilot-safe", "chat-slim", "passthrough-all"].map((p) =>
                  h(
                    "button",
                    {
                      key: p,
                      className: "dsh-gw-btn" + (state && state.preset === p ? " active" : ""),
                      disabled: busy,
                      onClick: () =>
                        run(() =>
                          apiJson("/preset", {
                            method: "POST",
                            body: JSON.stringify({ preset: p }),
                          })
                        ).catch(() => {}),
                    },
                    p
                  )
                )
              )
            ),
            h(
              "div",
              { className: "dsh-gw-muted", style: { marginTop: 10 } },
              last
                ? "最近装配（scope " + (last.scope || "unknown") + "）: " +
                    last.originalCount +
                    " → " +
                    last.filteredCount +
                    " 工具（本轮组装字节减少 " +
                    last.savedBytes +
                    " B（实测）/ ~" +
                    last.savedEstTokens +
                    " tok（估算）） · inspect " +
                    (t.inspect || 0) +
                    " 次 · call ok=" +
                    ((t.call && t.call.ok) || 0) +
                    " / mismatch=" +
                    ((t.call && t.call.versionMismatch) || 0) +
                    " / invalid=" +
                    ((t.call && t.call.invalidArgs) || 0)
                : "尚未观测到 assemble 装配调用（仅接管已确认的 on-demand/off 插件，核心工具、网关自身与 MCP 硬保护）"
            )
          ),
          h(
            "div",
            { className: "dsh-gw-card" },
            h("div", { style: { fontWeight: 600, marginBottom: 10 } }, "已纳管插件列表（每插件独立三档开关）"),
            rows.map((p) =>
              h(
                "div",
                { key: p.plugin, className: "dsh-gw-plugin" },
                h(
                  "div",
                  { className: "dsh-gw-row" },
                  h(
                    "div",
                    null,
                    h("strong", null, pluginLabel(p.plugin)),
                    p.customManaged ? " [手动纳管]" : "",
                    " ",
                    h(
                      "span",
                      { className: "dsh-gw-muted" },
                      "清单声明 " + p.declaredCount +
                        " · 已注册 " + (p.registeredCount === null || p.registeredCount === undefined ? "—" : p.registeredCount) +
                        " · 本轮可见 " + (p.visibleCount === null || p.visibleCount === undefined ? "—" : p.visibleCount) +
                        " · 本轮移除 " + (p.removedCount === null || p.removedCount === undefined ? "—" : p.removedCount) +
                        "（读 " + (p.readOnlyRegistered === null || p.readOnlyRegistered === undefined ? "—" : p.readOnlyRegistered) +
                        " / 写 " + (p.writeRegistered === null || p.writeRegistered === undefined ? "—" : p.writeRegistered) +
                        " / 未知 " + (p.unknownReadOnly === null || p.unknownReadOnly === undefined ? "—" : p.unknownReadOnly) +
                        "）· 定义 " + (p.schemaBytes === null || p.schemaBytes === undefined ? "—" : p.schemaBytes) + " B" +
                        (p.loadState === "not-loaded" ? " · 未加载（不计入节省）" : p.loadState === "unobserved" ? " · 本轮未观测" : "") +
                        " · " + p.summary
                    )
                  ),
                  h(
                    "div",
                    { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
                    ["always", "on-demand", "off"].map((m) =>
                      h(
                        "button",
                        {
                          key: m,
                          className:
                            "dsh-gw-btn" +
                            (p.mode === m ? (m === "off" ? " danger" : " active") : ""),
                          disabled: busy,
                          onClick: () =>
                            run(() =>
                              apiJson("/plugin-mode", {
                                method: "POST",
                                body: JSON.stringify({ plugin: p.plugin, mode: m }),
                              })
                            ).catch(() => {}),
                        },
                        m
                      )
                    ),
                    p.customManaged
                      ? h(
                          "button",
                          {
                            className: "dsh-gw-btn",
                            disabled: busy,
                            onClick: () =>
                              run(() =>
                                apiJson("/unmanage", {
                                  method: "POST",
                                  body: JSON.stringify({ plugin: p.plugin }),
                                })
                              ).catch(() => {}),
                          },
                          "撤销纳管"
                        )
                      : null
                  )
                )
              )
            )
          ),
          discovery
            ? h(
                "div",
                { className: "dsh-gw-card" },
                h(
                  "div",
                  { style: { fontWeight: 600, marginBottom: 10 } },
                  "其他已安装插件（未纳管 · 原样直通）" + unmanagedPlugins.length + " 个"
                ),
            h(
              "div",
              { className: "dsh-gw-muted", style: { marginBottom: 8 } },
              "网关只收有模型可见工具、且未受保护的插件；下面这些没纳管，工具表里原样直通。" +
                (unknownOwnerTools ? "工具归属未识别 " + unknownOwnerTools + " 个，不自动算到任何插件。" : "")
            ),
            unmanagedPlugins.map((p) =>
              h(
                "div",
                { key: p.name, className: "dsh-gw-plugin" },
                h(
                  "div",
                  { className: "dsh-gw-row" },
                  h("strong", null, pluginLabel(p.name)),
                  h(
                    "span",
                    { className: "dsh-gw-muted" },
                    p.isGatewaySelf
                      ? "网关自身（保护）"
                      : "未纳管 · 原样直通" +
                          (candidateToolsOf(p.name)
                            ? " · 候选 " + candidateToolsOf(p.name) + " 个工具（可手动确认纳管）"
                            : "")
                  )
                )
              )
            )
            )
              : null,
          h(Discovery, {
            data: discovery,
            error: discoveryError,
            busy,
            onManage: (payload) =>
              run(() =>
                apiJson("/manage", {
                  method: "POST",
                  body: JSON.stringify(payload),
                })
              ),
          }),
          h(
            "div",
            { className: "dsh-gw-card" },
            h("div", { style: { fontWeight: 600 } }, "本轮真实字节 Top 12（最近一轮 assemble 的工具定义）"),
            last && Array.isArray(last.topTools) && last.topTools.length
              ? h(
                  "pre",
                  { className: "dsh-gw-pre" },
                  last.topTools
                    .map(function (x) {
                      return String(x.bytes).padStart(7, " ") + " B  " + x.name + (x.managed ? "  [已纳管]" : "");
                    })
                    .join("\n")
                )
              : h("div", { className: "dsh-gw-muted" }, "等下一轮装配")
          ),
          h(
            "div",
            { className: "dsh-gw-card" },
            h("div", { style: { fontWeight: 600 } }, "三组基线观测账本（供应商未回传缓存字段如实标注 unmeasured）"),
            h("div", { className: "dsh-gw-muted", style: { marginTop: 4 } }, baseSummary),
            h("pre", { className: "dsh-gw-pre" }, base ? JSON.stringify(base, null, 2) : "loading…")
          )
        )
      );
    }

    return {
      inject: ["slots"],
      apply(ctx) {
        try {
          if (typeof document !== "undefined" && document.head) {
            let style = document.getElementById("dsh-plugin-gateway-style");
            if (!style) {
              style = document.createElement("style");
              style.id = "dsh-plugin-gateway-style";
              document.head.appendChild(style);
            }
            style.textContent = CSS;
          }
        } catch {}
        ctx.slots.inject("main", () =>
          ctx.slots.register({ name: "main", key: PANEL_ID }, Page)
        );
        ctx.slots.inject("sidebar.panellist", () =>
          ctx.slots.register(
            {
              name: "sidebar.panellist",
              id: PANEL_ID,
              order: 38,
              label: "插件网关",
            },
            PanelIcon
          )
        );
      },
    };
  },
});
