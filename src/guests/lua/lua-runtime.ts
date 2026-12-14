// The Lua side of Layout Eq's Lua guest, loaded once into the engine. It
// works a formula out in an environment of its own, built afresh for each
// formula from a fixed list of safe globals and copies of the standard
// tables, so no formula reaches another's state, the file system, the
// clock or a random number; it stops a formula after LIMIT steps; and it
// writes the value as JSON in the form every guest shares
// (`src/layout-eq/guest-language.ts`).

/** The globals a formula may use, besides the libraries below. */
export const SAFE_GLOBALS = [
    'assert', 'error', 'ipairs', 'next', 'pairs', 'pcall', 'rawequal', 'rawget', 'rawlen', 'rawset',
    'select', 'tonumber', 'tostring', 'type', 'xpcall', '_VERSION'
] as const;

/** The standard libraries a formula may use, each a copy of its own. */
export const SAFE_LIBRARIES = ['math', 'string', 'table', 'utf8'] as const;

/** Layout Eq's common functions, which every guest language is given under the same names. */
export const COMMON_FUNCTIONS = ['cell', 'coalesce', 'pressed', 'choose'] as const;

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

-- Layout Eq's common functions: the same names and meanings every guest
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

function layout_eq_check(code)
  local chunk, problem = compile(code, {})
  if chunk then return "" end
  return problem
end

-- The workbook's shared code: definitions every formula may use. It runs
-- afresh for each formula, in an environment of its own that holds no
-- shape, so a definition cannot read a shape and no formula changes
-- what another finds; what it defines is copied into the formula's.
local library = nil

function layout_eq_set_library(code)
  if code:match("^%s*$") then library = nil return "" end
  local chunk, problem = load(code, "=shared", "t", {})
  if not chunk then library = nil return problem end
  library = code
  return ""
end

function layout_eq_run(code, values_source)
  local values = load("return " .. values_source, "=values", "t", {})()
  local env = environment()
  -- A state's Next value draws random numbers from its seed, through Layout Eq.
  local draw = layout_eq_random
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
