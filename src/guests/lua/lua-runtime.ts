// The Lua side of Rikyu Builder's Lua guest, loaded once into the engine. It
// works a formula out in an environment of its own, built afresh for each
// formula from a fixed list of safe globals and copies of the standard
// tables, so no formula reaches another's state, the file system, the
// clock or a random number; it stops a formula after LIMIT steps; and it
// writes the value as JSON in the form every guest shares
// (`src/rikyu-builder/guest-language.ts`).

/** The globals a formula may use, besides the libraries below. */
export const SAFE_GLOBALS = [
    'assert', 'error', 'ipairs', 'next', 'pairs', 'pcall', 'rawequal', 'rawget', 'rawlen', 'rawset',
    'select', 'tonumber', 'tostring', 'type', 'xpcall', '_VERSION'
] as const;

/** The standard libraries a formula may use, each a copy of its own. */
export const SAFE_LIBRARIES = ['math', 'string', 'table', 'utf8'] as const;

/** Rikyu Builder's common functions, which every guest language is given under the same names. */
export const COMMON_FUNCTIONS = [
    'cell', 'coalesce', 'pressed', 'choose', 'latest',
    'as_date', 'as_time', 'as_datetime', 'to_datetime', 'to_timestamp', 'time_parts',
    'add_seconds', 'add_days', 'add_months', 'seconds_between', 'days_between', 'day_of_week'
] as const;

/** How many Lua steps (VM instructions) a formula may take. */
export const LIMIT = 10_000_000;

/** The longest string `string.rep` may make, in bytes. */
export const LONGEST_REPEAT = 1 << 24;

const list = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ');

export const RUNTIME = `
local SAFE = { ${list(SAFE_GLOBALS)} }
local LIBRARIES = { ${list(SAFE_LIBRARIES)} }
local LIMIT = ${LIMIT}
local LONGEST = ${LONGEST_REPEAT}

local load, pairs, ipairs, next, type, tostring, error, pcall = load, pairs, ipairs, next, type, tostring, error, pcall
local format, mtype, sort, pack, sethook = string.format, math.type, table.sort, table.pack, debug.sethook

-- A string method reaches the real string table, so the one way to make a
-- string too long to hold is guarded there.
local rep = string.rep
string.rep = function(s, n, sep)
  if type(s) == "string" and type(n) == "number" and n > 0 and (#s + #(sep or "")) * n > LONGEST then
    error("string.rep would make a string longer than 16 MiB", 2)
  end
  return rep(s, n, sep)
end

local function copy(t)
  local c = {}
  for k, v in pairs(t) do c[k] = v end
  return c
end

-- Rikyu Builder's common functions: the same names and meanings every guest
-- language is given, each counting as Lua counts, from 1.
local COMMON = {}
function COMMON.cell(grid, r, c)
  if type(grid) ~= "table" then return nil end
  local row = grid[r]
  if type(row) ~= "table" then return nil end
  return row[c]
end
function COMMON.coalesce(x, d)
  if x == nil then return d end
  return x
end
function COMMON.pressed(keys, code)
  if type(keys) ~= "table" or type(keys.pressed) ~= "table" then return false end
  for _, each in ipairs(keys.pressed) do
    if each == code then return true end
  end
  return false
end
function COMMON.choose(t, a, b)
  if t == true then return a end
  if t == false then return b end
  if t == nil then return nil end
  error("choose takes a truth (true, false or nil) first, not a " .. type(t), 2)
end
function COMMON.latest(list, n)
  if type(list) ~= "table" or n == nil then return nil end
  local out, from = {}, math.max(#list - n, 0)
  for i = from + 1, #list do out[#out + 1] = list[i] end
  return out
end

-- Rikyu Builder's dates and times (src/rikyu-builder/time-values.ts): { timestamp = s },
-- { datetime = s }, { date = n } and { time = s }, none holding a time zone;
-- a time zone is a value of its own, read from a shape, given to each
-- conversion between an instant and a calendar's name for it. The same
-- arithmetic as the Ajisai Words (src/guests/ajisai/time.ajisai).
local KINDS = { timestamp = true, datetime = true, date = true, time = true }
local DAY = 86400
local NO_CIVIL = "a timestamp is an instant and has no date or hour until a time zone names it: turn it into a datetime first with to_datetime and a time zone"
local function kind(v)
  if type(v) ~= "table" then return nil end
  local k, x = next(v)
  if k == nil or next(v, k) ~= nil or not KINDS[k] or type(x) ~= "number" then return nil end
  return k, x
end
local function is_zone(z)
  return type(z) == "table" and type(z.zone) == "string" and type(z.from) == "table" and type(z.offset) == "table"
end
local function need_zone(name, z)
  if not is_zone(z) then error(name .. " needs a time zone: a shape where one is typed, such as Asia/Tokyo, UTC or +09:00", 3) end
end
local function whole(x) return type(x) == "number" and x == math.floor(x) end
local function days_from_civil(y, m, d)
  y = y - (m <= 2 and 1 or 0)
  local era = y // 400
  local yoe = y - era * 400
  local mp = m > 2 and m - 3 or m + 9
  local doy = (153 * mp + 2) // 5 + d - 1
  local doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
  return era * 146097 + doe - 719468
end
local function civil_from_days(z)
  z = z + 719468
  local era = z // 146097
  local doe = z - era * 146097
  local yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
  local doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
  local mp = (5 * doy + 2) // 153
  local d = doy - (153 * mp + 2) // 5 + 1
  local m = mp < 10 and mp + 3 or mp - 9
  return yoe + era * 400 + (m <= 2 and 1 or 0), m, d
end
local function days_in_month(y, m)
  if m == 12 then return days_from_civil(y + 1, 1, 1) - days_from_civil(y, 12, 1) end
  return days_from_civil(y, m + 1, 1) - days_from_civil(y, m, 1)
end
local function ymd(f)
  if type(f) ~= "table" or #f ~= 3 then error("a date is written { year, month, day }", 3) end
  local y, m, d = f[1], f[2], f[3]
  if not (whole(y) and whole(m) and whole(d)) then error("a year, a month and a day are whole numbers", 3) end
  if m < 1 or m > 12 then error("a month is from 1 to 12", 3) end
  if d < 1 or d > days_in_month(y, m) then error("that month has no such day", 3) end
  return days_from_civil(y, m, d)
end
local function hms(f)
  if type(f) ~= "table" or (#f ~= 2 and #f ~= 3) then error("a time of day is written { hour, minute } or { hour, minute, second }", 3) end
  local h, mi, s = f[1], f[2], f[3] or 0
  if not (whole(h) and whole(mi)) then error("an hour and a minute are whole numbers", 3) end
  if h < 0 or h > 23 then error("an hour is from 0 to 23", 3) end
  if mi < 0 or mi > 59 then error("a minute is from 0 to 59", 3) end
  if type(s) ~= "number" or s < 0 or s >= 60 then error("a second is from 0 up to 60", 3) end
  return h * 3600 + mi * 60 + s
end
local function offset_at(z, t)
  local i = 1
  for j = 1, #z.from do
    if z.from[j] <= t then i = j else break end
  end
  return z.offset[i]
end
function COMMON.as_date(v)
  if v == nil then return nil end
  local k, x = kind(v)
  if k == "date" then return v end
  if k == "datetime" then return { date = x // DAY } end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k == nil and type(v) == "table" then return { date = ymd(v) } end
  error("as_date takes { year, month, day } or a datetime", 2)
end
function COMMON.as_time(v)
  if v == nil then return nil end
  local k, x = kind(v)
  if k == "time" then return v end
  if k == "datetime" then return { time = x % DAY } end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k == nil and type(v) == "table" then return { time = hms(v) } end
  error("as_time takes { hour, minute, second } or a datetime", 2)
end
function COMMON.as_datetime(v)
  if v == nil then return nil end
  local k, x = kind(v)
  if k == "datetime" then return v end
  if k == "date" then return { datetime = x * DAY } end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k ~= nil or type(v) ~= "table" then error("as_datetime takes { year, month, day, hour, minute, second }, { date, time } or a date", 2) end
  if #v == 2 then
    local dk, d = kind(v[1])
    local tk, t = kind(v[2])
    if dk ~= "date" or tk ~= "time" then error("as_datetime joins { date, time }: a date and then a time", 2) end
    return { datetime = d * DAY + t }
  end
  if #v < 5 then error("a datetime is written { year, month, day, hour, minute, second }", 2) end
  return { datetime = ymd({ v[1], v[2], v[3] }) * DAY + hms({ v[4], v[5], v[6] }) }
end
function COMMON.to_datetime(t, z)
  if t == nil or z == nil then return nil end
  need_zone("to_datetime", z)
  local k, s = kind(t)
  if k ~= "timestamp" then error("to_datetime names a timestamp as a datetime in a time zone; to_timestamp goes the other way", 2) end
  return { datetime = s + offset_at(z, s) }
end
function COMMON.to_timestamp(c, z)
  if c == nil or z == nil then return nil end
  need_zone("to_timestamp", z)
  local k, x = kind(c)
  if k ~= "datetime" and k ~= "date" then error("to_timestamp finds the instant a datetime (or a date, at its midnight) names in a time zone; to_datetime goes the other way", 2) end
  local l = k == "date" and x * DAY or x
  local p, q = offset_at(z, l - DAY), offset_at(z, l + DAY)
  if offset_at(z, l - q) == q and offset_at(z, l - p) ~= p then return { timestamp = l - q } end
  return { timestamp = l - p }
end
local function clock(s) return { s // 3600, (s // 60) % 60, s % 60 } end
function COMMON.time_parts(v)
  if v == nil then return nil end
  local k, x = kind(v)
  if k == "date" then return { civil_from_days(x) } end
  if k == "time" then return clock(x) end
  if k == "datetime" then
    local y, m, d = civil_from_days(x // DAY)
    local c = clock(x % DAY)
    return { y, m, d, c[1], c[2], c[3] }
  end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  error("time_parts takes a date, a time or a datetime", 2)
end
function COMMON.add_seconds(v, n)
  if v == nil or n == nil then return nil end
  local k, x = kind(v)
  if k == "timestamp" then return { timestamp = x + n } end
  if k == "datetime" then return { datetime = x + n } end
  if k == "time" then return { time = (x + n) % DAY } end
  if k == "date" then error("a date counts days: use add_days", 2) end
  error("add_seconds takes a timestamp, a datetime or a time", 2)
end
function COMMON.add_days(v, n)
  if v == nil or n == nil then return nil end
  if not whole(n) then error("add_days adds a whole number of days", 2) end
  local k, x = kind(v)
  if k == "date" then return { date = x + n } end
  if k == "datetime" then return { datetime = x + n * DAY } end
  if k == "timestamp" then error("a day is not always 86400 seconds where clocks change: turn the timestamp into a datetime with to_datetime and a time zone, or add seconds with add_seconds", 2) end
  error("add_days takes a date or a datetime", 2)
end
function COMMON.add_months(v, n)
  if v == nil or n == nil then return nil end
  if not whole(n) then error("add_months adds a whole number of months", 2) end
  local k, x = kind(v)
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k ~= "date" and k ~= "datetime" then error("add_months takes a date or a datetime", 2) end
  local s = k == "date" and x * DAY or x
  local y, m, d = civil_from_days(s // DAY)
  local a = y * 12 + (m - 1) + n
  local y2, m2 = a // 12, a % 12 + 1
  local e = days_from_civil(y2, m2, math.min(d, days_in_month(y2, m2)))
  if k == "date" then return { date = e } end
  return { datetime = e * DAY + s % DAY }
end
function COMMON.seconds_between(a, b)
  if a == nil or b == nil then return nil end
  local k, x = kind(a)
  if k == "date" then error("dates are apart by days: use days_between", 2) end
  if k ~= "timestamp" and k ~= "datetime" and k ~= "time" then error("seconds_between takes two timestamps, two datetimes or two times", 2) end
  local k2, y = kind(b)
  if k2 ~= k then error("a timestamp and a datetime (or a time) are different kinds and cannot be compared: turn one into the other with to_datetime or to_timestamp and a time zone", 2) end
  return y - x
end
function COMMON.days_between(a, b)
  if a == nil or b == nil then return nil end
  local k, x = kind(a)
  local k2, y = kind(b)
  if k == "timestamp" or k2 == "timestamp" then error(NO_CIVIL, 2) end
  if k ~= "date" or k2 ~= "date" then error("days_between counts the days between two dates: take a datetime date with as_date first", 2) end
  return y - x
end
function COMMON.day_of_week(v)
  if v == nil then return nil end
  local k, x = kind(v)
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k ~= "date" and k ~= "datetime" then error("day_of_week takes a date or a datetime", 2) end
  local days = k == "date" and x or x // DAY
  return (days + 3) % 7 + 1
end

local function environment()
  local env = {}
  for name, f in pairs(COMMON) do env[name] = f end
  for _, name in ipairs(SAFE) do env[name] = _G[name] end
  for _, name in ipairs(LIBRARIES) do env[name] = copy(_G[name]) end
  -- No formula's value may change from one working out to the next.
  env.math.random, env.math.randomseed = nil, nil
  return env
end

local function json_string(s)
  return '"' .. (s:gsub('[%c"\\\\]', function(c) return format("\\\\u%04x", c:byte()) end)) .. '"'
end

local KEY_ORDER = { number = 1, string = 2, boolean = 3 }

local function export(v, depth)
  if depth > 64 then error("a value nested deeper than 64 tables", 0) end
  local t = type(v)
  if t == "nil" then return '{"t":"nil"}' end
  if t == "boolean" then return v and '{"t":"bool","v":true}' or '{"t":"bool","v":false}' end
  if t == "number" then
    if mtype(v) == "integer" then return format('{"t":"num","n":"%d","d":"1"}', v) end
    return format('{"t":"float","v":"%.17g"}', v)
  end
  if t == "string" then return '{"t":"str","v":' .. json_string(v) .. '}' end
  if t == "table" then
    local keys, count = {}, 0
    for k in next, v do
      if KEY_ORDER[type(k)] == nil then error("a table with a " .. type(k) .. " key is not a value a shape can hold", 0) end
      count = count + 1
      keys[count] = k
    end
    local sequence = true
    for i = 1, count do if v[i] == nil then sequence = false break end end
    local parts = {}
    if sequence then
      for i = 1, count do parts[i] = export(v[i], depth + 1) end
      return '{"t":"list","items":[' .. table.concat(parts, ",") .. ']}'
    end
    sort(keys, function(a, b)
      local ta, tb = KEY_ORDER[type(a)], KEY_ORDER[type(b)]
      if ta ~= tb then return ta < tb end
      if type(a) == "boolean" then return (not a) and b end
      return a < b
    end)
    for i, k in ipairs(keys) do parts[i] = "[" .. export(k, depth + 1) .. "," .. export(v[k], depth + 1) .. "]" end
    return '{"t":"record","entries":[' .. table.concat(parts, ",") .. ']}'
  end
  error("a shape holds a value, not a " .. t, 0)
end

local function compile(code, env)
  local chunk, as_value = load("return " .. code, "=formula", "t", env)
  if chunk then return chunk end
  local statements, problem = load(code, "=formula", "t", env)
  if statements then return statements end
  -- Text that cannot even start as statements was meant as a value: say
  -- what is wrong with it as one.
  if problem:match("^formula:1: unexpected symbol near") then return nil, as_value end
  return nil, problem
end

function rikyu_builder_check(code)
  local chunk, problem = compile(code, {})
  if chunk then return "" end
  return problem
end

-- The workbook's shared code: definitions every formula may use. It runs
-- afresh for each formula, in an environment of its own that holds no
-- shape, so a definition cannot read a shape and no formula changes
-- what another finds; what it defines is copied into the formula's.
local library = nil

function rikyu_builder_set_library(code)
  if code:match("^%s*$") then library = nil return "" end
  local chunk, problem = load(code, "=shared", "t", {})
  if not chunk then library = nil return problem end
  library = code
  return ""
end

function rikyu_builder_run(code, values_source, sheets)
  local values = load("return " .. values_source, "=values", "t", {})()
  local env = environment()
  -- Each sheet the formula reads through is a table, even when every shape it reads there is empty (nil).
  for sheet in (sheets or ""):gmatch("[^,]+") do env[sheet] = {} end
  -- A state's Next value draws random numbers from its seed, through Rikyu Builder.
  local draw = rikyu_builder_random
  if draw then
    env.math.random = function(m, n)
      local r = draw()
      if m == nil then return r end
      if n == nil then m, n = 1, m end
      local low, high = math.tointeger(m), math.tointeger(n)
      if not low or not high then error("bad argument to 'random' (number has no integer representation)", 2) end
      if low > high then error("bad argument to 'random' (interval is empty)", 2) end
      return low + math.floor(r * (high - low + 1))
    end
  end
  local shared = nil
  if library then
    local own = environment()
    local chunk, problem = load(library, "=shared", "t", own)
    if not chunk then return "!Shared code: " .. problem end
    shared = { chunk = chunk, env = own }
  end
  for name, value in pairs(values) do
    local sheet, shape = name:match("^([%a_][%w_]*)%.([%a_][%w_]*)$")
    if sheet then
      local holder = rawget(env, sheet)
      if type(holder) ~= "table" then holder = {}; env[sheet] = holder end
      holder[shape] = value
    else
      env[name] = value
    end
  end
  local chunk, problem = compile(code, env)
  if not chunk then return "!" .. problem end
  sethook(function() error("This formula ran too long (more than " .. LIMIT .. " steps)", 0) end, "", LIMIT)
  if shared then
    local ok, failure = pcall(shared.chunk)
    if not ok then sethook() return "!Shared code: " .. tostring(failure) end
    -- A shape's value goes before a definition of the same name.
    for name, value in pairs(shared.env) do
      if values[name] == nil then env[name] = value end
    end
  end
  local results = pack(pcall(chunk))
  sethook()
  if not results[1] then return "!" .. tostring(results[2]) end
  if results.n > 2 then return "!A shape holds one value; this formula gives " .. (results.n - 1) end
  local ok, written = pcall(export, results[2], 0)
  if not ok then return "!" .. tostring(written) end
  return written
end
`;
