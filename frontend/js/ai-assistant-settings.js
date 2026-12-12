/* =============================================================================
   js/ai-assistant-settings.js  -  Admin Dashboard > Communications & AI settings
   > "AI field suggestions". The super administrator connects one AI provider
   (OpenAI, Anthropic Claude, Google Gemini or any OpenAI-compatible service),
   picks the model and limits, and turns on the Suggest buttons shown beside
   form fields across the portal.

   The API key is sent once to the admin_save_ai_assist_settings RPC, stored in
   Supabase Vault and never returned to any browser. The dashboard restricts
   this view to the super administrator; every RPC also checks it on the server.
   ============================================================================= */
(function () {
  "use strict";
  var PROVIDERS = [
    ["openai", "OpenAI", "gpt-4o-mini", "https://platform.openai.com/api-keys"],
    ["anthropic", "Anthropic (Claude)", "claude-haiku-5-5", "https://console.anthropic.com/settings/keys"],
    ["gemini", "Google Gemini", "gemini-2.0-flash", "https://aistudio.google.com/app/apikey"],
    ["openai_compatible", "Other OpenAI-compatible service", "", ""]
  ];
  function el(tag, attrs, text) { var n = document.createElement(tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); if (text != null) n.textContent = text; return n; }

  function mount(opts) {
    var root = opts.root, sb = opts.sb, toast = opts.toast || function () {};
    root.innerHTML =
      '<section class="panel" aria-labelledby="aiAssistTitle"><h2 id="aiAssistTitle">AI field suggestions</h2>' +
      '<p class="sub">When this is on, a <b>✦ Suggest</b> button appears beside text, long-text, date, number and drop-down fields across the portal: on the Student Portal, Tutor Portal, Admin Dashboard, HR workspace, application forms and the exam builder. Clicking it fills the field with a checked suggestion the person reviews before saving. “Fill empty” fills every empty field in the same form.</p>' +
      '<p class="sub">Suggestions are never offered for passwords, contact details, names, IDs, bank or payment details, grades, scores or money, or for students’ exam and assignment answers, and values from those fields are not sent to the provider.</p>' +
      '<details class="ai2-guide" open><summary>How to set up AI (about 5 minutes)</summary><ol>' +
      '<li><b>Choose a provider and create a key.</b> Sign in to the provider’s developer console and create an API key: OpenAI (platform.openai.com → API keys), Anthropic (console.anthropic.com → API keys) or Google Gemini (aistudio.google.com → Get API key). Add billing or a spending limit there first; the portal cannot do this for you. Use a key made only for this portal so it can be revoked on its own.</li>' +
      '<li><b>Pick the provider below.</b> The model box fills with a fast, low-cost model (for example <code>gpt-4o-mini</code>, <code>claude-haiku-5-5</code> or <code>gemini-2.0-flash</code>). You can type another model name your account can use. For “Other OpenAI-compatible service”, also enter its https:// base URL, ending in <code>/v1</code>.</li>' +
      '<li><b>Paste the key</b> into “API key”. It is stored encrypted in Supabase Vault, used only by the server and never shown again; the box stays empty after saving. To replace it, paste a new one; to remove it, press “Remove saved API key”.</li>' +
      '<li><b>Set limits.</b> The daily limit caps requests for the whole portal (a safe start is 500); the hourly limit caps each person (start with 30). When a limit is reached, the Suggest button pauses until the next hour or day; nothing else is affected.</li>' +
      '<li><b>Decide on public forms.</b> Leave “signed-out visitors” off unless you want applicants to get suggestions on the application and careers forms. Visitors are limited to 15 requests per hour each.</li>' +
      '<li><b>Add house style (optional)</b>, such as British English, tone, or facts every course description should mention.</li>' +
      '<li><b>Tick “Turn on AI Suggest buttons” and press Save.</b> The status line confirms the provider and model. Press <b>Test connection</b> to check the key with the provider, then open any course description in Admin, press <b>✦ Suggest</b>, then <b>Undo</b>.</li>' +
      '<li><b>Recruitment evidence review (HR).</b> If the provider is OpenAI, the HR evidence review uses this same key, so there is one key to manage. It is switched on separately by the Edge Function settings <code>RECRUITMENT_AI_REVIEW_ENABLED</code> and <code>RECRUITMENT_AI_MODEL</code>.</li>' +
      '</ol><p class="sub"><b>If something goes wrong:</b> press <b>Test connection</b>; it shows the provider’s exact reason. “No API credit” means the provider account needs billing set up or topped up (a ChatGPT Plus subscription does not include API credit). “Could not reach the AI service” usually means the key was revoked or mistyped, the model name is not available to your account, or the provider account has no credit; check them in the provider console and save again. “The AI settings are incomplete” means the provider, model or key is missing. “Suggestion limit” messages clear on their own, or raise the limits here. Usage for today appears under the Save button. To switch AI off at once, untick the box and save; the key stays saved.</p></details>' +
      '<div data-ai2-status role="status" aria-live="polite">Loading AI settings…</div>' +
      '<fieldset data-ai2-fields disabled class="ai2-grid">' +
      '<label class="f ai2-wide"><input type="checkbox" data-ai2="enabled"> Turn on AI Suggest buttons</label>' +
      '<label class="f">AI provider<select class="in" data-ai2="provider"><option value="">Choose a provider…</option>' + PROVIDERS.map(function (p) { return '<option value="' + p[0] + '">' + p[1] + "</option>"; }).join("") + "</select></label>" +
      '<label class="f">Model<input class="in" data-ai2="model" maxlength="120" autocomplete="off" spellcheck="false" placeholder="e.g. gpt-4o-mini"></label>' +
      '<label class="f ai2-wide" data-ai2-base hidden>Service base URL (https)<input class="in" data-ai2="base_url" maxlength="300" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/v1"></label>' +
      '<label class="f ai2-wide">API key<input class="in" type="password" data-ai2="api_key" maxlength="400" autocomplete="new-password" spellcheck="false" placeholder="Paste a new key to save or replace it"><small data-ai2-keyhelp class="sub"></small></label>' +
      '<label class="f">Daily request limit (whole portal)<input class="in" type="number" min="1" max="100000" data-ai2="daily_limit"></label>' +
      '<label class="f">Requests per person per hour<input class="in" type="number" min="1" max="1000" data-ai2="user_hourly_limit"></label>' +
      '<label class="f ai2-wide"><input type="checkbox" data-ai2="allow_public"> Also allow signed-out visitors on public forms (applications and careers). Limited to 15 requests per hour per visitor.</label>' +
      '<label class="f ai2-wide">House style and guidance for suggestions (optional)<textarea class="in" rows="3" maxlength="2000" data-ai2="guidance" data-no-suggest placeholder="e.g. Use British English. Course descriptions should mention practical studio work and site visits."></textarea></label>' +
      '<div class="row ai2-wide"><button type="button" class="btn" data-ai2-save>Save AI settings</button><button type="button" class="btn g" data-ai2-test>Test connection</button><button type="button" class="btn g" data-ai2-clear>Remove saved API key</button></div><div data-ai2-testresult role="status" aria-live="polite" hidden></div>' +
      "</fieldset><p class=\"sub\" data-ai2-usage></p></section>";
    var status = root.querySelector("[data-ai2-status]"), fields = root.querySelector("[data-ai2-fields]"), usage = root.querySelector("[data-ai2-usage]");
    var f = {}; root.querySelectorAll("[data-ai2]").forEach(function (n) { f[n.getAttribute("data-ai2")] = n; });
    var baseRow = root.querySelector("[data-ai2-base]"), keyHelp = root.querySelector("[data-ai2-keyhelp]");
    var loaded = null;

    function providerInfo(id) { return PROVIDERS.filter(function (p) { return p[0] === id; })[0] || null; }
    function syncProvider() {
      var p = providerInfo(f.provider.value); baseRow.hidden = f.provider.value !== "openai_compatible";
      f.model.placeholder = p && p[2] ? "e.g. " + p[2] : "Model name from your provider";
      keyHelp.textContent = "";
      if (p && p[3]) { keyHelp.append("Create a key at "); var a = el("a", { href: p[3], target: "_blank", rel: "noopener" }, p[3].replace(/^https:\/\//, "")); keyHelp.append(a, ". "); }
      keyHelp.append(loaded && loaded.key_set ? "A key is saved. Leave this blank to keep it." : "No key is saved yet.");
    }
    function show(d) {
      loaded = d; f.enabled.checked = !!d.enabled; f.provider.value = d.provider || ""; f.model.value = d.model || ""; f.base_url.value = d.base_url || "";
      f.api_key.value = ""; f.allow_public.checked = !!d.allow_public; f.daily_limit.value = d.daily_limit || 1000; f.user_hourly_limit.value = d.user_hourly_limit || 60; f.guidance.value = d.guidance || "";
      fields.disabled = false; syncProvider();
      var p = providerInfo(d.provider);
      status.className = "notice " + (d.enabled && d.key_set ? "s" : "i");
      status.textContent = d.enabled && d.key_set ? "AI Suggest is on: " + (p ? p[1] : d.provider) + " · " + d.model + "." : d.key_set ? "AI Suggest is off. A key is saved; turn it on when ready." : "AI Suggest is off. Choose a provider, enter the model and paste an API key to set it up.";
      usage.textContent = "Requests today: " + Number(d.requests_today || 0) + " · last 7 days: " + Number(d.requests_week || 0) + (d.updated_at ? " · settings last changed " + new Date(d.updated_at).toLocaleString("en-GB") : "");
      try { sessionStorage.removeItem("ahct_ai_status"); } catch (e) { /* ignore */ }
    }
    function payload(extra) {
      var out = { enabled: f.enabled.checked, provider: f.provider.value, model: f.model.value.trim(), base_url: f.base_url.value.trim(), api_key: f.api_key.value.trim(),
        allow_public: f.allow_public.checked, daily_limit: Number(f.daily_limit.value) || 1000, user_hourly_limit: Number(f.user_hourly_limit.value) || 60, guidance: f.guidance.value.trim() };
      Object.keys(extra || {}).forEach(function (k) { out[k] = extra[k]; });
      return out;
    }
    function check(p) {
      if (p.enabled && !p.provider) return "Choose an AI provider.";
      if (p.model && !/^[A-Za-z0-9._:\/-]{1,120}$/.test(p.model)) return "The model name can only contain letters, numbers and . _ : / -";
      if (p.enabled && !p.model) return "Enter the model name.";
      if (p.provider === "openai_compatible" && !/^https:\/\/\S{4,300}$/.test(p.base_url)) return "Enter the https:// base URL of the service.";
      if (p.enabled && !p.api_key && !(loaded && loaded.key_set)) return "Paste the API key before turning suggestions on.";
      return "";
    }
    async function save(extra, message) {
      var p = payload(extra), problem = check(p); if (problem) { status.className = "notice w"; status.textContent = problem; return; }
      fields.disabled = true; status.className = "notice i"; status.textContent = "Saving AI settings…";
      try {
        var r = await sb.rpc("admin_save_ai_assist_settings", { p_settings: p });
        if (r.error || !r.data) throw new Error(r.error && r.error.message ? r.error.message : "Save failed");
        if (root.isConnected) { show(r.data); toast(message || "AI settings saved."); if (window.AHSuggest) window.AHSuggest.refresh(); }
      } catch (e) {
        if (root.isConnected) { fields.disabled = false; status.className = "notice e"; status.textContent = "AI settings were not saved: " + (/vault/i.test(e.message) ? "Supabase Vault is not available on this project." : e.message); }
      }
    }
    f.provider.onchange = function () { var p = providerInfo(f.provider.value); if (p && p[2] && !f.model.value.trim()) f.model.value = p[2]; syncProvider(); };
    root.querySelector("[data-ai2-save]").onclick = function () { save(); };
    // Sends one tiny request to the provider with the saved key and shows the exact result
    // (for example "no API credit" versus "wrong key"). Save first if you changed anything.
    root.querySelector("[data-ai2-test]").onclick = async function () {
      var out = root.querySelector("[data-ai2-testresult]"), btn = this, C = window.APPLY_CONFIG || {};
      out.hidden = false; out.className = "notice i"; out.textContent = "Testing the saved provider, model and key…"; btn.disabled = true;
      try {
        var sess = (await sb.auth.getSession()).data.session;
        if (!sess || !C.SUPABASE_URL) throw new Error("Sign in again, then retry.");
        var res = await fetch(C.SUPABASE_URL + "/functions/v1/ai-suggest", { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + sess.access_token, "Content-Type": "application/json" }, body: JSON.stringify({ action: "test" }) });
        var j = await res.json().catch(function () { return {}; });
        if (!root.isConnected) return;
        out.className = "notice " + (j.ok ? "s" : "e");
        out.textContent = (j.ok ? "✓ " : "✗ ") + (j.message || j.error || "The test did not complete.") + (j.code ? " (provider code: " + j.code + ")" : "");
      } catch (e) { out.className = "notice e"; out.textContent = "✗ " + e.message; }
      btn.disabled = false;
    };
    root.querySelector("[data-ai2-clear]").onclick = function () {
      if (!loaded || !loaded.key_set) { status.className = "notice i"; status.textContent = "No API key is saved."; return; }
      if (!window.confirm("Remove the saved API key and turn AI suggestions off?")) return;
      f.enabled.checked = false; f.api_key.value = ""; save({ clear_key: true, enabled: false }, "API key removed. AI suggestions are off.");
    };
    sb.rpc("admin_get_ai_assist_settings").then(function (r) {
      if (!root.isConnected) return;
      if (r.error || !r.data) { status.className = "notice e"; status.textContent = "AI settings are unavailable. Apply database migration 074 and refresh."; return; }
      show(r.data);
    }, function () { if (root.isConnected) status.textContent = "AI settings are unavailable. Please refresh."; });
  }
  window.AHAiAssistantSettings = { mount: mount };
})();
