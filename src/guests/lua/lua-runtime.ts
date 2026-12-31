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
    'cell', 'coalesce', 'pressed', 'choose', 'latest', 'number_text',
    'as_date', 'as_time', 'as_datetime', 'to_datetime', 'to_timestamp', 'time_parts',
    'add_seconds', 'add_days', 'add_months', 'seconds_between', 'days_between', 'day_of_week',
    'earlier', 'sort_dates', 'date_text'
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

-- A number written with "places" digits after the point and a comma between
-- every three before it, rounded half away from zero as a shape's Decimal
-- places rounds: a float of at most 15 significant digits as the decimal it
-- is written as (2.675 to 2.68), any other as the binary fraction it is.
local function group(whole)
  local out = whole:reverse():gsub("(%d%d%d)", "%1,"):reverse()
  if out:sub(1, 1) == "," then out = out:sub(2) end
  return out
end
local function round_decimal(digits, point, places)
  -- digits: the significant digits; point: how many of them stand before the point.
  local keep = point + places
  if keep < 0 then return "0", true end
  local padded = digits .. string.rep("0", math.max(0, keep + 1 - #digits))
  local kept, next_digit = padded:sub(1, keep), padded:sub(keep + 1, keep + 1)
  if kept == "" then kept = "0" end
  if next_digit ~= "" and next_digit >= "5" then
    local carried = {}
    local carry = true
    for k = #kept, 1, -1 do
      local d = kept:byte(k) - 48
      if carry then d = d + 1; carry = d == 10; if carry then d = 0 end end
      carried[k] = string.char(48 + d)
    end
    kept = (carry and "1" or "") .. table.concat(carried)
  end
  return kept, false
end
local function number_text_one(x, places)
  if x == nil then return nil end
  if type(x) ~= "number" then error("number_text takes a number, not a " .. type(x), 3) end
  if x ~= x or x == math.huge or x == -math.huge then return tostring(x) end
  local written
  for k = 1, 15 do
    local s = format("%." .. k .. "g", x)
    if tonumber(s) == x then written = s; break end
  end
  local negative = x < 0
  local kept
  if written then
    local mantissa, exponent = written:match("^-?([%d%.]+)e([-+]%d+)$")
    mantissa = mantissa or written:match("^-?([%d%.]+)$")
    exponent = tonumber(exponent or "0")
    local whole, fraction = mantissa:match("^(%d*)%.?(%d*)$")
    local digits = (whole .. fraction):gsub("^0+", "")
    local point = #whole + exponent - (#(whole .. fraction) - #digits)
    if digits == "" then digits, point = "0", 1 end
    kept = round_decimal(digits, point, places)
  else
    kept = format("%." .. places .. "f", math.abs(x)):gsub("%.", "")
  end
  kept = kept:gsub("^0+", "")
  kept = string.rep("0", math.max(0, places + 1 - #kept)) .. kept
  local whole, fraction = kept:sub(1, #kept - places), kept:sub(#kept - places + 1)
  local zero = not kept:find("[1-9]")
  return (negative and not zero and "-" or "") .. group(whole) .. (places > 0 and ("." .. fraction) or "")
end
function COMMON.number_text(x, places)
  places = places or 0
  if type(places) ~= "number" or places ~= math.floor(places) or places < 0 or places > 20 then
    error("number_text takes a whole number of places from 0 to 20", 2)
  end
  places = math.tointeger(places)
  if type(x) == "table" then
    local out = {}
    for i, v in ipairs(x) do out[i] = number_text_one(v, places) end
    return out
  end
  return number_text_one(x, places)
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
-- A date or time made here, or read from a shape, compares with < and <=
-- (two of one kind), equals one of the same kind and amount with ==, and
-- writes itself as a shape shows it (tostring, ..).
local TIME_MT = {}
local function T(k, x) return setmetatable({ [k] = x }, TIME_MT) end
local function pad(n, w) return string.rep("0", w - #tostring(n)) .. tostring(n) end
local function year_text(y)
  if y >= 0 and y <= 9999 then return pad(y, 4) end
  return (y < 0 and "-" or "+") .. pad(math.abs(y), 4)
end
local function date_part(days)
  local y, m, d = civil_from_days(days)
  return year_text(y) .. "-" .. pad(m, 2) .. "-" .. pad(d, 2)
end
-- Seconds as a whole count and the digits after the point: exact when a
-- second's fraction has at most nine (the float's binary fraction then has
-- at most nine places), else rounded to nine and marked approximate.
local function split_seconds(s)
  local whole = math.floor(s)
  local fraction = s - whole
  local exact = fraction * 512 == math.floor(fraction * 512)
  local part = math.floor(fraction * 1e9 + (exact and 0 or 0.5))
  if part >= 1000000000 then whole, part = whole + 1, part - 1000000000 end
  local digits = part == 0 and "" or (pad(math.tointeger(part) or part, 9):gsub("0+$", ""))
  return math.tointeger(whole) or whole, digits, not exact
end
local function clock_text(second, digits)
  return pad(second // 3600, 2) .. ":" .. pad((second // 60) % 60, 2) .. ":" .. pad(second % 60, 2) .. (digits == "" and "" or "." .. digits)
end
local function date_text(v)
  if is_zone(v) then return v.zone end
  local k, x = kind(v)
  if k == nil then return nil end
  if k == "date" then return date_part(x) end
  local whole, digits, approximate = split_seconds(x)
  local mark = approximate and "≈" or ""
  if k == "time" then return mark .. clock_text(whole, digits) end
  local days, second = whole // DAY, whole % DAY
  if k == "timestamp" then return mark .. date_part(days) .. "T" .. clock_text(second, digits) .. "Z" end
  return mark .. date_part(days) .. " " .. clock_text(second, digits)
end
local KIND_MIX = "a %s and a %s are different kinds and cannot be compared: turn a timestamp into a datetime with to_datetime and a time zone, or take a datetime's date with as_date"
local function same_kind(a, b, name)
  local k, x = kind(a)
  local k2, y = kind(b)
  if k == nil or k2 == nil then error(name .. " compares two dates, two times, two datetimes or two timestamps", 3) end
  if k ~= k2 then error(format(KIND_MIX, k, k2), 3) end
  return x, y
end
TIME_MT.__lt = function(a, b) local x, y = same_kind(a, b, "<") return x < y end
TIME_MT.__le = function(a, b) local x, y = same_kind(a, b, "<=") return x <= y end
TIME_MT.__eq = function(a, b)
  local k, x = kind(a)
  local k2, y = kind(b)
  return k ~= nil and k == k2 and x == y
end
TIME_MT.__tostring = function(v) return date_text(v) or "a broken date" end
TIME_MT.__concat = function(a, b)
  local function text(v) if getmetatable(v) == TIME_MT then return date_text(v) end return v end
  return text(a) .. text(b)
end
-- A date or time a shape holds, anywhere inside a table, made one again.
local function mark_times(v, depth)
  if type(v) ~= "table" or depth > 64 then return v end
  if kind(v) ~= nil then return setmetatable(v, TIME_MT) end
  for _, item in pairs(v) do mark_times(item, depth + 1) end
  return v
end

-- Text a table's square reads as a date or a time (time-values.ts,
-- timeLiteral): 2027-01-04, 12:30 or 12:30:15.5, 2027-01-04 12:30 (T in
-- place of the space too), and with Z or +09:00 after it an instant.
local function read_clock(text)
  local h, mi, rest = text:match("^(%d%d?):(%d%d)(.*)$")
  if not h then return nil end
  local s, fraction = 0, 0
  if rest ~= "" then
    local sec, tail = rest:match("^:(%d%d)(.*)$")
    if not sec then return nil end
    s = tonumber(sec)
    if tail ~= "" then
      local digits = tail:match("^%.(%d+)$")
      if not digits then return nil end
      fraction = tonumber(digits) / 10 ^ #digits
    end
  end
  h, mi = tonumber(h), tonumber(mi)
  if h > 23 or mi > 59 or s > 59 then return nil end
  return h * 3600 + mi * 60 + s + fraction
end
local function read_offset(text)
  if text == "Z" then return 0 end
  local sign, h, mi = text:match("^([+-])(%d%d):(%d%d)$")
  if not sign then return nil end
  h, mi = tonumber(h), tonumber(mi)
  if h > 18 or mi > 59 then return nil end
  return (sign == "-" and -1 or 1) * (h * 3600 + mi * 60)
end
local function read_text(text)
  text = text:match("^%s*(.-)%s*$")
  local y, m, d, rest = text:match("^(%d%d%d%d)%-(%d%d)%-(%d%d)(.*)$")
  if not y then
    local s = read_clock(text)
    return s and T("time", s)
  end
  local days = ymd({ tonumber(y), tonumber(m), tonumber(d) })
  if rest == "" then return T("date", days) end
  local clock = rest:match("^[T ](.*)$")
  if not clock then return nil end
  local offset = 0
  local c, z = clock:match("^(.-)(Z)$")
  if not c then c, z = clock:match("^(.-)([+-]%d%d:%d%d)$") end
  if c then clock, offset = c, read_offset(z) end
  local s = read_clock(clock)
  if s == nil or offset == nil then return nil end
  if z then return T("timestamp", days * DAY + s - offset) end
  return T("datetime", days * DAY + s)
end
local function untext(v, name)
  if type(v) ~= "string" then return v end
  local read = read_text(v)
  if read == nil then error(name .. " reads a date or time written as text, such as 2027-01-04, 12:30 or 2027-01-04 12:30; '" .. v .. "' is none", 3) end
  return read
end
function COMMON.as_date(v)
  if v == nil then return nil end
  v = untext(v, "as_date")
  local k, x = kind(v)
  if k == "date" then return v end
  if k == "datetime" then return T("date", x // DAY) end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k == nil and type(v) == "table" then return T("date", ymd(v)) end
  error("as_date takes { year, month, day } or a datetime", 2)
end
function COMMON.as_time(v)
  if v == nil then return nil end
  v = untext(v, "as_time")
  local k, x = kind(v)
  if k == "time" then return v end
  if k == "datetime" then return T("time", x % DAY) end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k == nil and type(v) == "table" then return T("time", hms(v)) end
  error("as_time takes { hour, minute, second } or a datetime", 2)
end
function COMMON.as_datetime(v)
  if v == nil then return nil end
  v = untext(v, "as_datetime")
  local k, x = kind(v)
  if k == "datetime" then return v end
  if k == "date" then return T("datetime", x * DAY) end
  if k == "timestamp" then error(NO_CIVIL, 2) end
  if k ~= nil or type(v) ~= "table" then error("as_datetime takes { year, month, day, hour, minute, second }, { date, time } or a date", 2) end
  if #v == 2 then
    local dk, d = kind(v[1])
    local tk, t = kind(v[2])
    if dk ~= "date" or tk ~= "time" then error("as_datetime joins { date, time }: a date and then a time", 2) end
    return T("datetime", d * DAY + t)
  end
  if #v < 5 then error("a datetime is written { year, month, day, hour, minute, second }", 2) end
  return T("datetime", ymd({ v[1], v[2], v[3] }) * DAY + hms({ v[4], v[5], v[6] }))
end
function COMMON.to_datetime(t, z)
  if t == nil or z == nil then return nil end
  need_zone("to_datetime", z)
  local k, s = kind(t)
  if k ~= "timestamp" then error("to_datetime names a timestamp as a datetime in a time zone; to_timestamp goes the other way", 2) end
  return T("datetime", s + offset_at(z, s))
end
function COMMON.to_timestamp(c, z)
  if c == nil or z == nil then return nil end
  need_zone("to_timestamp", z)
  local k, x = kind(c)
  if k ~= "datetime" and k ~= "date" then error("to_timestamp finds the instant a datetime (or a date, at its midnight) names in a time zone; to_datetime goes the other way", 2) end
  local l = k == "date" and x * DAY or x
  local p, q = offset_at(z, l - DAY), offset_at(z, l + DAY)
  if offset_at(z, l - q) == q and offset_at(z, l - p) ~= p then return T("timestamp", l - q) end
  return T("timestamp", l - p)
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
  if k == "timestamp" then return T("timestamp", x + n) end
  if k == "datetime" then return T("datetime", x + n) end
  if k == "time" then return T("time", (x + n) % DAY) end
  if k == "date" then error("a date counts days: use add_days", 2) end
  error("add_seconds takes a timestamp, a datetime or a time", 2)
end
function COMMON.add_days(v, n)
  if v == nil or n == nil then return nil end
  if not whole(n) then error("add_days adds a whole number of days", 2) end
  local k, x = kind(v)
  if k == "date" then return T("date", x + n) end
  if k == "datetime" then return T("datetime", x + n * DAY) end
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
  if k == "date" then return T("date", e) end
  return T("datetime", e * DAY + s % DAY)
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

local function earlier_one(a, b)
  if a == nil or b == nil then return nil end
  local x, y = same_kind(a, b, "earlier")
  return x < y
end
-- A list (a table's date column) is compared value by value, with one value or with a list as long (W-09).
local function is_list(v) return type(v) == "table" and kind(v) == nil end
function COMMON.earlier(a, b)
  if is_list(a) and is_list(b) then
    if #a ~= #b then error("earlier compares two lists of the same length, value by value", 2) end
    local out = {}
    for i = 1, #a do out[i] = earlier_one(a[i], b[i]) end
    return out
  elseif is_list(a) then
    local out = {}
    for i = 1, #a do out[i] = earlier_one(a[i], b) end
    return out
  elseif is_list(b) then
    local out = {}
    for i = 1, #b do out[i] = earlier_one(a, b[i]) end
    return out
  end
  return earlier_one(a, b)
end
function COMMON.sort_dates(list)
  if list == nil then return nil end
  if type(list) ~= "table" or kind(list) ~= nil then error("sort_dates sorts a list of dates, times, datetimes or timestamps", 2) end
  local sorted, k = {}, nil
  for i, v in ipairs(list) do
    local vk = kind(v)
    if vk == nil then error("sort_dates sorts a list of dates, times, datetimes or timestamps; item " .. i .. " is none", 2) end
    if k ~= nil and vk ~= k then error(format(KIND_MIX, k, vk), 2) end
    k = vk
    sorted[i] = mark_times(v, 0)
  end
  table.sort(sorted, function(a, b) return a[k] < b[k] end)
  return sorted
end
function COMMON.date_text(v)
  if v == nil then return nil end
  local text = date_text(v)
  if text == nil then error("date_text takes a date, a time, a datetime, a timestamp or a time zone", 2) end
  return text
end

-- Given a list where it takes one value (a table's date column), each of
-- these answers a list, value by value, as earlier does; an element
-- refused refuses the whole list, the first in order as it would be alone.
local function is_array(v)
  return type(v) == "table" and kind(v) == nil and not is_zone(v) and (next(v) == nil or #v > 0)
end
-- An element's refusal is given as the function alone would give it, not
-- as said from inside this wrapper.
local function alone(f, ...)
  local ok, answer = pcall(f, ...)
  if ok then return answer end
  if type(answer) == "string" then answer = (answer:gsub('^%[string "[^"]*"%]:%d+: ', '')) end
  error(answer, 0)
end
local function each(list, f, ...)
  local out = {}
  for i = 1, #list do out[i] = alone(f, list[i], ...) end
  return out
end
-- as_date, as_time and as_datetime read a list value by value when each
-- element is a text or one of these values; any other list is a value's parts.
local function is_values(v)
  if not is_array(v) then return false end
  for i = 1, #v do
    local x = v[i]
    if type(x) ~= "string" and kind(x) == nil then return false end
  end
  return true
end
local function pairwise(a, b, f, name)
  if is_array(a) and is_array(b) then
    if #a ~= #b then error(name .. " takes two lists of the same length, value by value", 3) end
    local out = {}
    for i = 1, #a do out[i] = alone(f, a[i], b[i]) end
    return out
  elseif is_array(a) then
    return each(a, f, b)
  elseif is_array(b) then
    local out = {}
    for i = 1, #b do out[i] = alone(f, a, b[i]) end
    return out
  end
  return alone(f, a, b)
end
do
  local one = {}
  for _, name in ipairs({ "as_date", "as_time", "as_datetime", "to_datetime", "to_timestamp", "time_parts",
      "add_seconds", "add_days", "add_months", "seconds_between", "days_between", "day_of_week", "date_text" }) do
    one[name] = COMMON[name]
  end
  for _, name in ipairs({ "as_date", "as_time" }) do
    COMMON[name] = function(v) if is_values(v) then return each(v, one[name]) end return alone(one[name], v) end
  end
  function COMMON.as_datetime(v)
    if is_values(v) and not (#v == 2 and kind(v[1]) == "date" and kind(v[2]) == "time") then return each(v, one.as_datetime) end
    return alone(one.as_datetime, v)
  end
  for _, name in ipairs({ "time_parts", "day_of_week", "date_text" }) do
    COMMON[name] = function(v) if is_array(v) then return each(v, one[name]) end return alone(one[name], v) end
  end
  for _, name in ipairs({ "to_datetime", "to_timestamp" }) do
    COMMON[name] = function(v, z) if is_array(v) then return each(v, one[name], z) end return alone(one[name], v, z) end
  end
  local earlier_each = COMMON.earlier
  function COMMON.earlier(a, b) return alone(earlier_each, a, b) end
  for _, name in ipairs({ "add_seconds", "add_days", "add_months", "seconds_between", "days_between" }) do
    COMMON[name] = function(a, b) return pairwise(a, b, one[name], name) end
  end
end

-- A Record from a shape, its keys walked by pairs in the order the shape
-- shows them (then any key a formula adds, in Lua's order), and written
-- back in that order when a formula gives it as its value.
local function ordered(t, keys)
  local listed = {}
  for _, k in ipairs(keys) do listed[k] = true end
  return setmetatable(t, {
    __order = keys,
    __listed = listed,
    __pairs = function(self)
      local i, rest = 0, nil
      return function()
        while i < #keys do
          i = i + 1
          local k = keys[i]
          local v = rawget(self, k)
          if v ~= nil then return k, v end
        end
        while true do
          local v
          rest, v = next(self, rest)
          if rest == nil then return nil end
          if not listed[rest] then return rest, v end
        end
      end, self, nil
    end
  })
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
    local mt = getmetatable(v)
    local listed = type(mt) == "table" and mt.__listed or nil
    sort(keys, function(a, b)
      if listed then
        local la, lb = listed[a], listed[b]
        if la and lb then return false end
        if la ~= lb then return la ~= nil end
      end
      local ta, tb = KEY_ORDER[type(a)], KEY_ORDER[type(b)]
      if ta ~= tb then return ta < tb end
      if type(a) == "boolean" then return (not a) and b end
      return a < b
    end)
    if listed then
      -- The shape's keys first, in its order; table.sort is not stable, so they are put back in place.
      local first, n = {}, 0
      for _, k in ipairs(mt.__order) do if rawget(v, k) ~= nil then n = n + 1; first[n] = k end end
      for i = 1, n do keys[i] = first[i] end
    end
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
  local values = load("return " .. values_source, "=values", "t", { ordered = ordered })()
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
    -- The shared code's math is copied into the formula's over its own, so it draws the same random numbers (R-2).
    own.math.random = env.math.random
    local chunk, problem = load(library, "=shared", "t", own)
    if not chunk then return "!Shared code: " .. problem end
    shared = { chunk = chunk, env = own }
  end
  for name, value in pairs(values) do
    mark_times(value, 0)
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
