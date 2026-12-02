-- SPDX-License-Identifier: MIT
-- CastDeck PGM Bridge para OBS Studio
-- Cria/atualiza uma Browser Source do OBS apontando para a saída WebRTC local do CastDeck.
-- Requer OBS 30+ no mesmo computador do CastDeck.

obs = obslua

local VERSION = "1.0.0"
local DEFAULT_SERVER = "http://127.0.0.1:3000"
local KEY_SERVER = "server"
local KEY_STUDIO = "studio"
local KEY_STUDIO_ID = "studio_id"
local KEY_SIGNAL = "signal"
local KEY_WIDTH = "width"
local KEY_HEIGHT = "height"
local KEY_FPS = "fps"
local KEY_AUDIO = "audio"
local settings_ref = nil

local function log(level, msg)
  obs.script_log(level, "[CastDeck] " .. tostring(msg))
end

local function trim(s)
  return (tostring(s or ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

local function normalize_server(s)
  s = trim(s)
  if s == "" then s = DEFAULT_SERVER end
  return (s:gsub("/+$", ""))
end

-- HTTP mínimo sem dependências externas. No Windows usa PowerShell; nos outros, curl.
local function http_get(url)
  local f
  if package.config:sub(1, 1) == "\\" then
    local cmd = string.format([[powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $ProgressPreference='SilentlyContinue'; (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 '%s').Content } catch { }"]], url)
    f = io.popen(cmd, "r")
  else
    f = io.popen(string.format("curl -fsS --max-time 3 '%s' 2>/dev/null", url), "r")
  end
  if not f then return nil end
  local out = f:read("*a")
  f:close()
  if not out or out == "" then return nil end
  return out
end

local function discover_studios(server)
  local body = http_get(normalize_server(server) .. "/api/studios")
  local list = {}
  if not body then return list end
  for obj in body:gmatch("{(.-)}") do
    local id = obj:match('"id"%s*:%s*"([^"]+)"')
    local name = obj:match('"name"%s*:%s*"([^"]+)"')
    if id and id ~= "" then
      list[#list + 1] = { id = id, name = name and name ~= "" and name or id }
    end
  end
  return list
end

local function get_string(key, fallback)
  if settings_ref then
    local v = obs.obs_data_get_string(settings_ref, key)
    if v and v ~= "" then return v end
  end
  return fallback or ""
end

local function get_int(key, fallback)
  if settings_ref then
    local v = obs.obs_data_get_int(settings_ref, key)
    if v and v > 0 then return v end
  end
  return fallback
end

local function get_bool(key, fallback)
  if settings_ref then return obs.obs_data_get_bool(settings_ref, key) end
  return fallback
end

local function studio_id_value()
  local id = trim(get_string(KEY_STUDIO, ""))
  if id == "" then id = trim(get_string(KEY_STUDIO_ID, "")) end
  return id
end

local function selected_signal()
  local s = trim(get_string(KEY_SIGNAL, "pgm"))
  if s ~= "vpgm" then s = "pgm" end
  return s
end

local function build_url(server, studio, signal)
  return normalize_server(server) .. "/out/" .. studio .. "?src=" .. signal
end

local function source_name(studio, signal)
  local label = signal == "vpgm" and "Vertical" or "PGM"
  return "CastDeck " .. label .. " — " .. studio
end

local function browser_settings(url, width, height, fps, audio)
  local s = obs.obs_data_create()
  obs.obs_data_set_string(s, "url", url)
  obs.obs_data_set_int(s, "width", width)
  obs.obs_data_set_int(s, "height", height)
  obs.obs_data_set_bool(s, "fps_custom", true)
  obs.obs_data_set_int(s, "fps", fps)
  obs.obs_data_set_bool(s, "shutdown", false)
  obs.obs_data_set_bool(s, "restart_when_active", true)
  obs.obs_data_set_bool(s, "reroute_audio", audio)
  obs.obs_data_set_string(s, "css", "html,body{background:transparent!important;margin:0;overflow:hidden}video{width:100%;height:100%;object-fit:contain}")
  return s
end

local function fit_item(item, width, height)
  local vi = obs.obs_get_video_info()
  local cw = vi and vi.base_width or width
  local ch = vi and vi.base_height or height
  if not cw or not ch or cw < 1 or ch < 1 then return end
  local scale = math.min(cw / width, ch / height)
  local pos = obs.vec2()
  pos.x = math.max(0, (cw - width * scale) / 2)
  pos.y = math.max(0, (ch - height * scale) / 2)
  obs.obs_sceneitem_set_pos(item, pos)
  local sc = obs.vec2()
  sc.x = scale
  sc.y = scale
  obs.obs_sceneitem_set_scale(item, sc)
end

local function connect_source(props, prop)
  local studio = studio_id_value()
  local server = get_string(KEY_SERVER, DEFAULT_SERVER)
  if studio == "" then
    log(obs.LOG_ERROR, "Escolha um estúdio na lista ou cole o ID do estúdio.")
    return false
  end
  local signal = selected_signal()
  local width = math.max(320, math.min(3840, get_int(KEY_WIDTH, 1920)))
  local height = math.max(180, math.min(2160, get_int(KEY_HEIGHT, 1080)))
  local fps = math.max(1, math.min(120, get_int(KEY_FPS, 60)))
  local audio = get_bool(KEY_AUDIO, true)
  local url = build_url(server, studio, signal)
  local name = source_name(studio, signal)

  local source = obs.obs_get_source_by_name(name)
  local created = false
  local bs = browser_settings(url, width, height, fps, audio)
  if source then
    if obs.obs_source_get_id(source) ~= "browser_source" then
      log(obs.LOG_ERROR, "Já existe uma fonte chamada '" .. name .. "' que não é uma Browser Source. Renomeie-a.")
      obs.obs_data_release(bs)
      obs.obs_source_release(source)
      return false
    end
    obs.obs_source_update(source, bs)
  else
    source = obs.obs_source_create("browser_source", name, bs, nil)
    created = source ~= nil
  end
  obs.obs_data_release(bs)

  if not source then
    log(obs.LOG_ERROR, "Não foi possível criar a Browser Source no OBS.")
    return false
  end

  local scene_source = obs.obs_frontend_get_current_scene()
  if not scene_source then
    log(obs.LOG_ERROR, "Nenhum scene ativo no OBS. Selecione um scene antes de conectar.")
    obs.obs_source_release(source)
    return false
  end
  local scene = obs.obs_scene_from_source(scene_source)
  local item = scene and obs.obs_scene_find_source(scene, name)
  if not item and scene then item = obs.obs_scene_add(scene, source) end
  if item then fit_item(item, width, height) end

  obs.obs_source_release(scene_source)
  obs.obs_source_release(source)

  log(obs.LOG_INFO, string.format("%s fonte '%s' (%s) — %s.",
    created and "Criada" or "Atualizada", name, signal == "vpgm" and "9:16" or "16:9", url))
  return true
end

local function remove_source(props, prop)
  local studio = studio_id_value()
  if studio == "" then
    log(obs.LOG_WARNING, "Escolha o estúdio cuja fonte será removida.")
    return false
  end
  local name = source_name(studio, selected_signal())
  local source = obs.obs_get_source_by_name(name)
  if not source then
    log(obs.LOG_WARNING, "Fonte '" .. name .. "' não encontrada.")
    return false
  end
  local scene_source = obs.obs_frontend_get_current_scene()
  if scene_source then
    local scene = obs.obs_scene_from_source(scene_source)
    local item = scene and obs.obs_scene_find_source(scene, name)
    if item then obs.obs_sceneitem_remove(item) end
    obs.obs_source_release(scene_source)
  end
  obs.obs_source_release(source)
  log(obs.LOG_INFO, "Fonte '" .. name .. "' removida do scene atual.")
  return true
end

local function open_preview(props, prop)
  local studio = studio_id_value()
  if studio == "" then
    log(obs.LOG_WARNING, "Escolha um estúdio antes de abrir a prévia.")
    return false
  end
  local url = build_url(get_string(KEY_SERVER, DEFAULT_SERVER), studio, selected_signal())
  if package.config:sub(1, 1) == "\\" then
    os.execute('start "" "' .. url .. '"')
  else
    os.execute('xdg-open "' .. url .. '" >/dev/null 2>&1 &')
  end
  return false
end

function script_description()
  return "CastDeck PGM Bridge v" .. VERSION .. " — cria uma Browser Source 16:9/9:16 com o programa do CastDeck, áudio e 60 fps, na mesma máquina."
end

function script_defaults(settings)
  obs.obs_data_set_default_string(settings, KEY_SERVER, DEFAULT_SERVER)
  obs.obs_data_set_default_string(settings, KEY_SIGNAL, "pgm")
  obs.obs_data_set_default_int(settings, KEY_WIDTH, 1920)
  obs.obs_data_set_default_int(settings, KEY_HEIGHT, 1080)
  obs.obs_data_set_default_int(settings, KEY_FPS, 60)
  obs.obs_data_set_default_bool(settings, KEY_AUDIO, true)
end

function script_load(settings)
  settings_ref = settings
  log(obs.LOG_INFO, "Carregado. Servidor padrão: " .. DEFAULT_SERVER)
end

function script_update(settings)
  settings_ref = settings
end

function script_unload()
  settings_ref = nil
end

function script_properties()
  local props = obs.obs_properties_create()
  local server = get_string(KEY_SERVER, DEFAULT_SERVER)
  local studios = discover_studios(server)

  obs.obs_properties_add_text(props, KEY_SERVER, "Servidor CastDeck", obs.OBS_TEXT_DEFAULT)

  local list = obs.obs_properties_add_list(props, KEY_STUDIO, "Estúdio", obs.OBS_COMBO_TYPE_LIST, obs.OBS_COMBO_FORMAT_STRING)
  if #studios == 0 then
    obs.obs_property_list_add_string(list, "Nenhum estúdio encontrado — cole o ID abaixo", "")
  else
    for _, s in ipairs(studios) do
      obs.obs_property_list_add_string(list, s.name .. "  (" .. s.id .. ")", s.id)
    end
  end

  obs.obs_properties_add_text(props, KEY_STUDIO_ID, "Ou cole o ID do estúdio", obs.OBS_TEXT_DEFAULT)

  local sig = obs.obs_properties_add_list(props, KEY_SIGNAL, "Sinal", obs.OBS_COMBO_TYPE_LIST, obs.OBS_COMBO_FORMAT_STRING)
  obs.obs_property_list_add_string(sig, "Programa horizontal (PGM 16:9)", "pgm")
  obs.obs_property_list_add_string(sig, "Programa vertical (9:16)", "vpgm")

  obs.obs_properties_add_int(props, KEY_WIDTH, "Largura da fonte", 320, 3840, 1)
  obs.obs_properties_add_int(props, KEY_HEIGHT, "Altura da fonte", 180, 2160, 1)
  obs.obs_properties_add_int(props, KEY_FPS, "FPS", 1, 120, 1)
  obs.obs_properties_add_bool(props, KEY_AUDIO, "Incluir áudio do programa")

  obs.obs_properties_add_button(props, "connect", "Criar / atualizar fonte no OBS", connect_source)
  obs.obs_properties_add_button(props, "preview", "Abrir prévia no navegador", open_preview)
  obs.obs_properties_add_button(props, "remove", "Remover fonte do scene atual", remove_source)

  if #studios == 0 then
    log(obs.LOG_WARNING, "Nenhum estúdio encontrado. Abra o CastDeck e recarregue o script em Ferramentas → Scripts.")
  end
  return props
end
