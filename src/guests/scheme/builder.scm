;; The body of (rikyu builder): see builder.sld.

;; ------------------------------------------------------------ NIL, Records

;; NIL: Rikyu Builder's empty value (an empty square, a value not there), as
;; Scheme has none of its own. It is not #f: (if nil ...) takes the first
;; branch, as any value but #f does; ask (nil? x).
(define-record-type <nil> (%make-nil) nil?)
(define nil (%make-nil))

;; A Record: keys and values in the order they were given, as a shape
;; shows them. A key is a string, a number or a truth value; a symbol key
;; is its name as a string ('price and "price" are one key).
(define-record-type <record> (%make-record keys values) record?
  (keys %record-keys) (values %record-values))

(define (%key k who)
  (cond ((symbol? k) (symbol->string k))
        ((or (string? k) (number? k) (boolean? k)) k)
        (else (error (string-append who ": a key is a symbol, a string, a number or a truth value") k))))

(define (%record-from pairs)
  ;; pairs: ((key . value) ...), later keys replacing earlier ones in place.
  ;; keys and values gather in reverse, side by side, so a key found at
  ;; `at` in keys has its value at `at` in values.
  (let loop ((pairs pairs) (keys '()) (values '()))
    (if (null? pairs)
        (%make-record (reverse keys) (reverse values))
        (let* ((k (caar pairs)) (v (cdar pairs)) (at (list-index (lambda (x) (equal? x k)) keys)))
          (if at
              (loop (cdr pairs) keys (append (take values at) (list v) (drop values (+ at 1))))
              (loop (cdr pairs) (cons k keys) (cons v values)))))))

(define (record . kvs)
  (let loop ((kvs kvs) (pairs '()))
    (cond ((null? kvs) (%record-from (reverse pairs)))
          ((null? (cdr kvs)) (error "record: a key without a value" (car kvs)))
          (else (loop (cddr kvs) (cons (cons (%key (car kvs) "record") (cadr kvs)) pairs))))))

(define (record-ref r k . default)
  (unless (record? r) (error "record-ref: not a Record" r))
  (let ((k (%key k "record-ref")))
    (let loop ((keys (%record-keys r)) (values (%record-values r)))
      (cond ((null? keys) (if (pair? default) (car default) nil))
            ((equal? (car keys) k) (car values))
            (else (loop (cdr keys) (cdr values)))))))

(define (record-keys r) (unless (record? r) (error "record-keys: not a Record" r)) (%record-keys r))
(define (record-values r) (unless (record? r) (error "record-values: not a Record" r)) (%record-values r))
(define (record->alist r) (map cons (record-keys r) (record-values r)))
(define (alist->record alist)
  (%record-from (map (lambda (p) (cons (%key (car p) "alist->record") (cdr p))) alist)))
(define (record-set r k v)
  (%record-from (append (record->alist r) (list (cons (%key k "record-set") v)))))

;; ------------------------------------------------------------ guarded makers

;; The longest list, vector or string a formula may make at once.
(define %biggest 16777216)
(define (%size who n)
  (when (and (exact-integer? n) (> n %biggest))
    (error (string-append who ": more than 16777216 elements") n)))
(define (make-vector n . fill) (%size "make-vector" n) (apply %base-make-vector n fill))
(define (make-string n . fill) (%size "make-string" n) (apply %base-make-string n fill))
(define (make-list n . fill) (%size "make-list" n) (apply %base-make-list n fill))
(define (iota n . rest) (%size "iota" n) (apply %base-iota n rest))

;; apply, with + and * worked out a number at a time: Chibi-Scheme's own
;; takes time growing with the square of the count for those two (K-04).
;; The first number goes through the procedure alone, so a value that is
;; no number is refused as before.
(define (apply f . args)
  (if (and (or (eq? f +) (eq? f *)) (pair? args) (list? (last args)))
      (let ((all (append (drop-right args 1) (last args))))
        (if (null? all)
            (f)
            (fold (lambda (x acc) (f acc x)) (f (car all)) (cdr all))))
      (%base-apply %base-apply f args)))

;; expt, refusing an exact result of more than 100,000 bits (about 30,000
;; digits) before working it out: such a number takes many seconds to
;; make and to write, and the steps a formula may take cannot stop it (K-04).
(define %most-bits 100000)
(define (%log2 n)
  ;; About log2 n, n an exact whole number above 0.
  (let ((bits (string-length (number->string n 2))))
    (if (< bits 1000) (/ (log (inexact n)) (log 2)) (- bits 1))))
(define (expt base power)
  (when (and (exact? base) (rational? base) (not (zero? base)) (exact-integer? power)
             (> (* (abs power) (max (%log2 (abs (numerator base))) (%log2 (denominator base)))) %most-bits))
    (error "expt: an exact result of more than 100000 bits (about 30000 digits)" base power))
  (%base-expt base power))

(define (exact->inexact x) (inexact x))
(define (inexact->exact x) (exact x))

;; ------------------------------------------------------------ random

;; In a state's Next value, a number from 0 up to 1 drawn from its seed
;; through Rikyu Builder: (random) such a number, (random n) a whole number
;; from 0 up to n - 1. Elsewhere a formula gives the same value every time.
(define %random #f)
(define (%set-random! source) (set! %random source))
(define (random . n)
  (unless %random
    (error "random is available only in a state's Next value: a formula gives the same value every time"))
  (let ((r (%random)))
    (cond ((null? n) r)
          ((and (exact-integer? (car n)) (positive? (car n))) (exact (floor (* r (car n)))))
          (else (error "random: give a whole number above 0" (car n))))))

;; ------------------------------------------------------------ common functions

(define (%listy? x) (or (list? x) (vector? x)))
(define (%ref x i)
  (cond ((and (list? x) (exact-integer? i) (>= i 0) (< i (length x))) (list-ref x i))
        ((and (vector? x) (exact-integer? i) (>= i 0) (< i (vector-length x))) (vector-ref x i))
        (else nil)))

;; (cell grid r c): the square at row r and column c of a List of rows, counted from 0 as Scheme counts; nil where there is none.
(define (cell grid r c)
  (let ((row (%ref grid r)))
    (if (%listy? row) (%ref row c) nil)))

(define (coalesce x d) (if (nil? x) d x))

(define (pressed keys code)
  (and (record? keys)
       (let ((held (record-ref keys "pressed")))
         (and (list? held) (member code held) #t))))

(define (choose t a b)
  (cond ((eq? t #t) a)
        ((eq? t #f) b)
        ((nil? t) nil)
        (else (error "choose takes a truth (#t, #f or nil) first" t))))

(define (latest lst n)
  (if (or (not (list? lst)) (nil? n))
      nil
      (drop lst (max (- (length lst) n) 0))))

;; A number written with `places` digits after the point and a comma
;; between every three before it, rounded half away from zero as a shape's
;; Decimal places rounds: an inexact number of at most 15 significant
;; digits as the decimal it is written as (2.675 to 2.68), any other as the
;; binary fraction it is.
(define (%group digits)
  (let loop ((cs (reverse (string->list digits))) (n 0) (out '()))
    (cond ((null? cs) (list->string out))
          ((and (> n 0) (= 0 (modulo n 3))) (loop (cdr cs) (+ n 1) (cons (car cs) (cons #\, out))))
          (else (loop (cdr cs) (+ n 1) (cons (car cs) out))))))
(define (%significant written)
  ;; How many significant digits a number as number->string writes it has.
  (let* ((mantissa (let loop ((cs (string->list written)) (out '()))
                     (if (or (null? cs) (memv (car cs) '(#\e #\E))) (reverse out) (loop (cdr cs) (cons (car cs) out)))))
         (digits (filter char-numeric? mantissa))
         (trimmed (drop-while (lambda (c) (char=? c #\0)) digits)))
    (length trimmed)))
(define (%decimal written)
  ;; The exact number a decimal numeral such as -2.675 or 1.5e-7 names.
  (let* ((cs (string->list written))
         (negative (and (pair? cs) (char=? (car cs) #\-)))
         (cs (if (and (pair? cs) (memv (car cs) '(#\- #\+))) (cdr cs) cs))
         (e-at (list-index (lambda (c) (memv c '(#\e #\E))) cs))
         (mantissa (if e-at (take cs e-at) cs))
         (exponent (if e-at (string->number (list->string (drop cs (+ e-at 1)))) 0))
         (point (list-index (lambda (c) (char=? c #\.)) mantissa))
         (digits (filter char-numeric? mantissa))
         (after (if point (- (length mantissa) point 1) 0))
         (n (string->number (list->string digits))))
    (* (if negative -1 1) n (expt 10 (- exponent after)))))
(define (%as-decimal x)
  (let ((written (number->string x)))
    (if (<= (%significant written) 15) (%decimal written) (exact x))))
(define (%number-text-one x places)
  (cond ((nil? x) nil)
        ((not (real? x)) (error "number-text takes a number" x))
        ((and (inexact? x) (or (nan? x) (infinite? x))) (number->string x))
        (else
         (let* ((e (if (exact? x) x (%as-decimal x)))
                (scaled (* (abs e) (expt 10 places)))
                (rounded (let ((f (floor scaled))) (if (>= (- scaled f) 1/2) (+ f 1) f)))
                (digits (number->string rounded))
                (padded (string-append (make-string (max 0 (- (+ places 1) (string-length digits))) #\0) digits))
                (cut (- (string-length padded) places))
                (whole (substring padded 0 cut))
                (fraction (substring padded cut (string-length padded))))
           (string-append (if (and (negative? e) (positive? rounded)) "-" "")
                          (%group whole)
                          (if (> places 0) (string-append "." fraction) ""))))))
(define (number-text x . places)
  (let ((places (if (pair? places) (car places) 0)))
    (unless (and (exact-integer? places) (<= 0 places 20))
      (error "number-text takes a whole number of places from 0 to 20" places))
    (if (list? x)
        (map (lambda (v) (%number-text-one v places)) x)
        (%number-text-one x places))))

;; ------------------------------------------------------------ dates and times

;; Rikyu Builder's dates and times (src/rikyu-builder/time-values.ts), each a
;; Record of one key: (record 'timestamp s), (record 'datetime s),
;; (record 'date n) and (record 'time s), none holding a time zone; a time
;; zone is a value of its own, read from a shape, given to each conversion
;; between an instant and a calendar's name for it. The same arithmetic as
;; Ajisai's Words (src/guests/ajisai/time.ajisai) and Lua's functions, in
;; exact numbers: a second's fraction is kept as it is.
(define %kinds '("timestamp" "datetime" "date" "time"))
(define %day 86400)
(define %no-civil "a timestamp is an instant and has no date or hour until a time zone names it: turn it into a datetime first with to-datetime and a time zone")
(define (%kind v)
  ;; The kind of a date or time value, or #f.
  (and (record? v)
       (= 1 (length (%record-keys v)))
       (member (car (%record-keys v)) %kinds)
       (real? (car (%record-values v)))
       (car (%record-keys v))))
(define (%amount v) (exact (car (%record-values v))))
(define (%time kind x) (%make-record (list kind) (list x)))
(define (%zone? z)
  (and (record? z) (string? (record-ref z "zone")) (list? (record-ref z "from")) (list? (record-ref z "offset"))))
(define (%need-zone who z)
  (unless (%zone? z)
    (error (string-append who " needs a time zone: a shape where one is typed, such as Asia/Tokyo, UTC or +09:00"))))
(define (%whole? x) (and (real? x) (exact? x) (integer? x)))
(define (%days-from-civil y m d)
  (let* ((y (if (<= m 2) (- y 1) y))
         (era (floor-quotient y 400))
         (yoe (- y (* era 400)))
         (mp (if (> m 2) (- m 3) (+ m 9)))
         (doy (+ (floor-quotient (+ (* 153 mp) 2) 5) d -1))
         (doe (+ (* yoe 365) (floor-quotient yoe 4) (- (floor-quotient yoe 100)) doy)))
    (+ (* era 146097) doe -719468)))
(define (%civil-from-days z)
  (let* ((z (+ z 719468))
         (era (floor-quotient z 146097))
         (doe (- z (* era 146097)))
         (yoe (floor-quotient (- doe (floor-quotient doe 1460) (- (floor-quotient doe 36524)) (floor-quotient doe 146096)) 365))
         (doy (- doe (+ (* 365 yoe) (floor-quotient yoe 4) (- (floor-quotient yoe 100)))))
         (mp (floor-quotient (+ (* 5 doy) 2) 153))
         (d (+ (- doy (floor-quotient (+ (* 153 mp) 2) 5)) 1))
         (m (if (< mp 10) (+ mp 3) (- mp 9))))
    (list (+ yoe (* era 400) (if (<= m 2) 1 0)) m d)))
(define (%days-in-month y m)
  (if (= m 12)
      (- (%days-from-civil (+ y 1) 1 1) (%days-from-civil y 12 1))
      (- (%days-from-civil y (+ m 1) 1) (%days-from-civil y m 1))))
(define (%ymd f)
  (unless (and (list? f) (= (length f) 3)) (error "a date is written (list year month day)"))
  (let ((y (car f)) (m (cadr f)) (d (caddr f)))
    (unless (and (%whole? y) (%whole? m) (%whole? d)) (error "a year, a month and a day are whole numbers"))
    (unless (<= 1 m 12) (error "a month is from 1 to 12"))
    (unless (<= 1 d (%days-in-month y m)) (error "that month has no such day"))
    (%days-from-civil y m d)))
(define (%hms f)
  (unless (and (list? f) (<= 2 (length f) 3)) (error "a time of day is written (list hour minute) or (list hour minute second)"))
  (let ((h (car f)) (mi (cadr f)) (s (if (= (length f) 3) (caddr f) 0)))
    (unless (and (%whole? h) (%whole? mi)) (error "an hour and a minute are whole numbers"))
    (unless (<= 0 h 23) (error "an hour is from 0 to 23"))
    (unless (<= 0 mi 59) (error "a minute is from 0 to 59"))
    (unless (and (real? s) (<= 0 s) (< s 60)) (error "a second is from 0 up to 60"))
    (+ (* h 3600) (* mi 60) (exact s))))
(define (%offset-at z t)
  (let loop ((from (record-ref z "from")) (offset (record-ref z "offset")) (now (car (record-ref z "offset"))))
    (if (or (null? from) (> (car from) t))
        now
        (loop (cdr from) (cdr offset) (car offset)))))

(define (%pad n w) (let ((s (number->string n))) (string-append (make-string (max 0 (- w (string-length s))) #\0) s)))
(define (%year-text y)
  (if (<= 0 y 9999) (%pad y 4) (string-append (if (< y 0) "-" "+") (%pad (abs y) 4))))
(define (%date-part days)
  (let ((c (%civil-from-days days)))
    (string-append (%year-text (car c)) "-" (%pad (cadr c) 2) "-" (%pad (caddr c) 2))))
;; Seconds as a whole count and the digits after the point: exactly when
;; they have at most nine, else rounded to nine and marked approximate.
(define (%split-seconds s)
  (let* ((unit 1000000000)
         (exactly (integer? (* s unit)))
         (scaled (floor (+ (* s unit) 1/2)))
         (whole (floor-quotient scaled unit))
         (part (floor-remainder scaled unit))
         (digits (if (= part 0) ""
                     (let loop ((t (%pad part 9)))
                       (if (char=? (string-ref t (- (string-length t) 1)) #\0) (loop (substring t 0 (- (string-length t) 1))) t)))))
    (list whole digits (not exactly))))
(define (%clock-text second digits)
  (string-append (%pad (floor-quotient second 3600) 2) ":" (%pad (modulo (floor-quotient second 60) 60) 2) ":" (%pad (modulo second 60) 2)
                 (if (string=? digits "") "" (string-append "." digits))))
(define (%date-text v)
  (if (%zone? v)
      (record-ref v "zone")
      (let ((k (%kind v)))
        (cond ((not k) #f)
              ((string=? k "date") (%date-part (%amount v)))
              (else
               (let* ((split (%split-seconds (%amount v)))
                      (whole (car split)) (digits (cadr split))
                      (mark (if (caddr split) "≈" "")))
                 (cond ((string=? k "time") (string-append mark (%clock-text whole digits)))
                       ((string=? k "timestamp")
                        (string-append mark (%date-part (floor-quotient whole %day)) "T" (%clock-text (floor-remainder whole %day) digits) "Z"))
                       (else
                        (string-append mark (%date-part (floor-quotient whole %day)) " " (%clock-text (floor-remainder whole %day) digits))))))))))
(define (%kind-mix a b)
  (string-append "a " a " and a " b " are different kinds and cannot be compared: turn a timestamp into a datetime with to-datetime and a time zone, or take a datetime's date with as-date"))
(define (%same-kind a b who)
  (let ((k (%kind a)) (k2 (%kind b)))
    (unless (and k k2) (error (string-append who " compares two dates, two times, two datetimes or two timestamps")))
    (unless (string=? k k2) (error (%kind-mix k k2)))
    k))

;; Text a table's square reads as a date or a time (time-values.ts,
;; timeLiteral): 2027-01-04, 12:30 or 12:30:15.5, 2027-01-04 12:30 (T in
;; place of the space too), and with Z or +09:00 after it an instant.
(define (%digits? s) (and (> (string-length s) 0) (every char-numeric? (string->list s))))
(define (%read-clock t)
  ;; t: "h:mm", "hh:mm:ss" or "hh:mm:ss.fff"; seconds since midnight, or #f.
  (let* ((parts (%split t #\:)) (n (length parts)))
    (and (<= 2 n 3)
         (let* ((h (car parts)) (mi (cadr parts))
                (sec (if (= n 3) (%split (caddr parts) #\.) '("0"))))
           (and (<= 1 (string-length h) 2) (%digits? h)
                (= 2 (string-length mi)) (%digits? mi)
                (<= 1 (length sec) 2)
                (or (= n 2) (= 2 (string-length (car sec))))
                (%digits? (car sec))
                (or (null? (cdr sec)) (%digits? (cadr sec)))
                (let ((h (string->number h)) (mi (string->number mi)) (s (string->number (car sec)))
                      (fraction (if (null? (cdr sec)) 0 (/ (string->number (cadr sec)) (expt 10 (string-length (cadr sec)))))))
                  (and (<= h 23) (<= mi 59) (<= s 59)
                       (+ (* h 3600) (* mi 60) s fraction))))))))
(define (%split s c)
  (let loop ((cs (string->list s)) (part '()) (out '()))
    (cond ((null? cs) (reverse (cons (list->string (reverse part)) out)))
          ((char=? (car cs) c) (loop (cdr cs) '() (cons (list->string (reverse part)) out)))
          (else (loop (cdr cs) (cons (car cs) part) out)))))
(define (%read-offset t)
  (cond ((string=? t "Z") 0)
        ((and (= (string-length t) 6) (memv (string-ref t 0) '(#\+ #\-)) (char=? (string-ref t 3) #\:)
              (%digits? (substring t 1 3)) (%digits? (substring t 4 6)))
         (let ((h (string->number (substring t 1 3))) (mi (string->number (substring t 4 6))))
           (and (<= h 18) (<= mi 59) (* (if (char=? (string-ref t 0) #\-) -1 1) (+ (* h 3600) (* mi 60))))))
        (else #f)))
(define (%trim s)
  (let* ((cs (string->list s))
         (cs (drop-while char-whitespace? cs))
         (cs (reverse (drop-while char-whitespace? (reverse cs)))))
    (list->string cs)))
(define (%read-text text)
  (let ((t (%trim text)))
    (if (not (and (>= (string-length t) 10) (char=? (string-ref t 4) #\-) (char=? (string-ref t 7) #\-)
                  (%digits? (substring t 0 4)) (%digits? (substring t 5 7)) (%digits? (substring t 8 10))))
        (let ((s (%read-clock t))) (and s (%time "time" s)))
        (let* ((y (string->number (substring t 0 4))) (m (string->number (substring t 5 7))) (d (string->number (substring t 8 10)))
               (rest (substring t 10 (string-length t))))
          (and (<= 1 m 12) (<= 1 d (%days-in-month y m))
               (let ((days (%days-from-civil y m d)))
                 (cond ((string=? rest "") (%time "date" days))
                       ((not (memv (string-ref rest 0) '(#\T #\space))) #f)
                       (else
                        (let* ((clock (substring rest 1 (string-length rest)))
                               (n (string-length clock))
                               (zone (cond ((and (> n 0) (char=? (string-ref clock (- n 1)) #\Z)) "Z")
                                           ((and (> n 6) (memv (string-ref clock (- n 6)) '(#\+ #\-))) (substring clock (- n 6) n))
                                           (else #f)))
                               (clock (if zone (substring clock 0 (- n (string-length zone))) clock))
                               (s (%read-clock clock))
                               (offset (if zone (%read-offset zone) 0)))
                          (and s offset
                               (if zone
                                   (%time "timestamp" (- (+ (* days %day) s) offset))
                                   (%time "datetime" (+ (* days %day) s)))))))))))))
(define (%untext v who)
  (if (string? v)
      (or (%read-text v)
          (error (string-append who " reads a date or time written as text, such as 2027-01-04, 12:30 or 2027-01-04 12:30; this is none") v))
      v))

(define (%as-date-1 v)
  (if (nil? v) nil
      (let* ((v (%untext v "as-date")) (k (%kind v)))
        (cond ((equal? k "date") v)
              ((equal? k "datetime") (%time "date" (floor-quotient (%amount v) %day)))
              ((equal? k "timestamp") (error %no-civil))
              ((and (not k) (list? v)) (%time "date" (%ymd v)))
              (else (error "as-date takes (list year month day) or a datetime"))))))
(define (%as-time-1 v)
  (if (nil? v) nil
      (let* ((v (%untext v "as-time")) (k (%kind v)))
        (cond ((equal? k "time") v)
              ((equal? k "datetime") (%time "time" (floor-remainder (%amount v) %day)))
              ((equal? k "timestamp") (error %no-civil))
              ((and (not k) (list? v)) (%time "time" (%hms v)))
              (else (error "as-time takes (list hour minute second) or a datetime"))))))
(define (%as-datetime-1 v)
  (if (nil? v) nil
      (let* ((v (%untext v "as-datetime")) (k (%kind v)))
        (cond ((equal? k "datetime") v)
              ((equal? k "date") (%time "datetime" (* (%amount v) %day)))
              ((equal? k "timestamp") (error %no-civil))
              ((or k (not (list? v))) (error "as-datetime takes (list year month day hour minute second), (list date time) or a date"))
              ((= (length v) 2)
               (unless (and (equal? (%kind (car v)) "date") (equal? (%kind (cadr v)) "time"))
                 (error "as-datetime joins (list date time): a date and then a time"))
               (%time "datetime" (+ (* (%amount (car v)) %day) (%amount (cadr v)))))
              ((< (length v) 5) (error "a datetime is written (list year month day hour minute second)"))
              (else (%time "datetime" (+ (* (%ymd (take v 3)) %day) (%hms (drop v 3)))))))))
(define (%to-datetime-1 t z)
  (if (or (nil? t) (nil? z)) nil
      (begin
        (%need-zone "to-datetime" z)
        (unless (equal? (%kind t) "timestamp") (error "to-datetime names a timestamp as a datetime in a time zone; to-timestamp goes the other way"))
        (let ((s (%amount t))) (%time "datetime" (+ s (%offset-at z s)))))))
(define (%to-timestamp-1 c z)
  (if (or (nil? c) (nil? z)) nil
      (begin
        (%need-zone "to-timestamp" z)
        (let ((k (%kind c)))
          (unless (member k '("datetime" "date"))
            (error "to-timestamp finds the instant a datetime (or a date, at its midnight) names in a time zone; to-datetime goes the other way"))
          (let* ((l (if (equal? k "date") (* (%amount c) %day) (%amount c)))
                 (p (%offset-at z (- l %day))) (q (%offset-at z (+ l %day))))
            (if (and (= (%offset-at z (- l q)) q) (not (= (%offset-at z (- l p)) p)))
                (%time "timestamp" (- l q))
                (%time "timestamp" (- l p))))))))
(define (%clock s) (list (floor-quotient s 3600) (modulo (floor-quotient s 60) 60) (floor-remainder s 60)))
(define (%time-parts-1 v)
  (if (nil? v) nil
      (let ((k (%kind v)))
        (cond ((equal? k "date") (%civil-from-days (%amount v)))
              ((equal? k "time") (%clock (%amount v)))
              ((equal? k "datetime")
               (append (%civil-from-days (floor-quotient (%amount v) %day)) (%clock (floor-remainder (%amount v) %day))))
              ((equal? k "timestamp") (error %no-civil))
              (else (error "time-parts takes a date, a time or a datetime"))))))
(define (%add-seconds-1 v n)
  (if (or (nil? v) (nil? n)) nil
      (let ((k (%kind v)) (n (exact n)))
        (cond ((member k '("timestamp" "datetime")) (%time k (+ (%amount v) n)))
              ((equal? k "time") (%time "time" (floor-remainder (+ (%amount v) n) %day)))
              ((equal? k "date") (error "a date counts days: use add-days"))
              (else (error "add-seconds takes a timestamp, a datetime or a time"))))))
(define (%add-days-1 v n)
  (if (or (nil? v) (nil? n)) nil
      (let ((k (%kind v)))
        (unless (and (integer? n) (exact? n)) (error "add-days adds a whole number of days"))
        (cond ((equal? k "date") (%time "date" (+ (%amount v) n)))
              ((equal? k "datetime") (%time "datetime" (+ (%amount v) (* n %day))))
              ((equal? k "timestamp") (error "a day is not always 86400 seconds where clocks change: turn the timestamp into a datetime with to-datetime and a time zone, or add seconds with add-seconds"))
              (else (error "add-days takes a date or a datetime"))))))
(define (%add-months-1 v n)
  (if (or (nil? v) (nil? n)) nil
      (let ((k (%kind v)))
        (unless (and (integer? n) (exact? n)) (error "add-months adds a whole number of months"))
        (cond ((equal? k "timestamp") (error %no-civil))
              ((not (member k '("date" "datetime"))) (error "add-months takes a date or a datetime"))
              (else
               (let* ((s (if (equal? k "date") (* (%amount v) %day) (%amount v)))
                      (c (%civil-from-days (floor-quotient s %day)))
                      (a (+ (* (car c) 12) (- (cadr c) 1) n))
                      (y2 (floor-quotient a 12)) (m2 (+ (floor-remainder a 12) 1))
                      (e (%days-from-civil y2 m2 (min (caddr c) (%days-in-month y2 m2)))))
                 (if (equal? k "date")
                     (%time "date" e)
                     (%time "datetime" (+ (* e %day) (floor-remainder s %day))))))))))
(define (%seconds-between-1 a b)
  (if (or (nil? a) (nil? b)) nil
      (let ((k (%kind a)))
        (cond ((equal? k "date") (error "dates are apart by days: use days-between"))
              ((not (member k '("timestamp" "datetime" "time"))) (error "seconds-between takes two timestamps, two datetimes or two times"))
              ((not (equal? (%kind b) k)) (error "a timestamp and a datetime (or a time) are different kinds and cannot be compared: turn one into the other with to-datetime or to-timestamp and a time zone"))
              (else (- (%amount b) (%amount a)))))))
(define (%days-between-1 a b)
  (if (or (nil? a) (nil? b)) nil
      (let ((k (%kind a)) (k2 (%kind b)))
        (cond ((or (equal? k "timestamp") (equal? k2 "timestamp")) (error %no-civil))
              ((not (and (equal? k "date") (equal? k2 "date"))) (error "days-between counts the days between two dates: take a datetime's date with as-date first"))
              (else (- (%amount b) (%amount a)))))))
(define (%day-of-week-1 v)
  (if (nil? v) nil
      (let ((k (%kind v)))
        (cond ((equal? k "timestamp") (error %no-civil))
              ((not (member k '("date" "datetime"))) (error "day-of-week takes a date or a datetime"))
              (else (+ (floor-remainder (+ (if (equal? k "date") (%amount v) (floor-quotient (%amount v) %day)) 3) 7) 1))))))
(define (%earlier-one a b)
  (if (or (nil? a) (nil? b)) nil
      (begin (%same-kind a b "earlier") (< (%amount a) (%amount b)))))
;; A list (a table's date column) is compared value by value, with one value or with a list as long (W-09).
(define (earlier a b)
  (cond ((and (list? a) (list? b))
         (unless (= (length a) (length b)) (error "earlier compares two lists of the same length, value by value"))
         (map %earlier-one a b))
        ((list? a) (map (lambda (x) (%earlier-one x b)) a))
        ((list? b) (map (lambda (y) (%earlier-one a y)) b))
        (else (%earlier-one a b))))
(define (sort-dates lst)
  (cond ((nil? lst) nil)
        ((not (list? lst)) (error "sort-dates sorts a list of dates, times, datetimes or timestamps"))
        (else
         (let loop ((rest lst) (k #f) (i 1))
           (unless (null? rest)
             (let ((vk (%kind (car rest))))
               (unless vk (error "sort-dates sorts a list of dates, times, datetimes or timestamps; this item is none" i))
               (when (and k (not (string=? k vk))) (error (%kind-mix k vk)))
               (loop (cdr rest) vk (+ i 1)))))
         (sort lst (lambda (a b) (< (%amount a) (%amount b)))))))
(define (%date-text-1 v)
  (if (nil? v) nil
      (or (%date-text v) (error "date-text takes a date, a time, a datetime, a timestamp or a time zone"))))

;; Given a list where it takes one value (a table's date column), each of
;; these answers a list, value by value, as earlier does; an element refused
;; refuses the whole list, the first in order as it would be alone.
(define (%values? v)
  ;; as-date, as-time and as-datetime read a list value by value when each
  ;; element is a text, one of these values or nil; any other list is a value's parts.
  (and (list? v) (every (lambda (x) (or (string? x) (nil? x) (%kind x))) v)))
(define (%pairwise a b f who)
  (cond ((and (list? a) (list? b))
         (unless (= (length a) (length b)) (error (string-append who " takes two lists of the same length, value by value")))
         (map f a b))
        ((list? a) (map (lambda (x) (f x b)) a))
        ((list? b) (map (lambda (y) (f a y)) b))
        (else (f a b))))
(define (as-date v) (if (%values? v) (map %as-date-1 v) (%as-date-1 v)))
(define (as-time v) (if (%values? v) (map %as-time-1 v) (%as-time-1 v)))
(define (as-datetime v)
  (if (and (%values? v) (not (and (= (length v) 2) (equal? (%kind (car v)) "date") (equal? (%kind (cadr v)) "time"))))
      (map %as-datetime-1 v)
      (%as-datetime-1 v)))
(define (time-parts v) (if (list? v) (map %time-parts-1 v) (%time-parts-1 v)))
(define (day-of-week v) (if (list? v) (map %day-of-week-1 v) (%day-of-week-1 v)))
(define (date-text v) (if (list? v) (map %date-text-1 v) (%date-text-1 v)))
(define (to-datetime v z) (if (list? v) (map (lambda (x) (%to-datetime-1 x z)) v) (%to-datetime-1 v z)))
(define (to-timestamp v z) (if (list? v) (map (lambda (x) (%to-timestamp-1 x z)) v) (%to-timestamp-1 v z)))
(define (add-seconds a b) (%pairwise a b %add-seconds-1 "add-seconds"))
(define (add-days a b) (%pairwise a b %add-days-1 "add-days"))
(define (add-months a b) (%pairwise a b %add-months-1 "add-months"))
(define (seconds-between a b) (%pairwise a b %seconds-between-1 "seconds-between"))
(define (days-between a b) (%pairwise a b %days-between-1 "days-between"))

;; ------------------------------------------------------------ the value a shape holds

;; A value as JSON in the form every guest shares (src/rikyu-builder/guest-language.ts).
(define (%json-string s)
  (let ((out (open-output-string)))
    (write-char #\" out)
    (string-for-each
     (lambda (c)
       (cond ((char=? c #\") (write-string "\\\"" out))
             ((char=? c #\\) (write-string "\\\\" out))
             ((< (char->integer c) 32)
              (let ((hex (number->string (char->integer c) 16)))
                (write-string (string-append "\\u" (make-string (- 4 (string-length hex)) #\0) hex) out)))
             (else (write-char c out))))
     s)
    (write-char #\" out)
    (get-output-string out)))
(define (%join parts)
  ;; Written into one port: joining string by string made each List's text again for every element (K-04).
  (let ((out (open-output-string)))
    (unless (null? parts)
      (write-string (car parts) out)
      (for-each (lambda (p) (write-char #\, out) (write-string p out)) (cdr parts)))
    (get-output-string out)))
(define (%export v depth)
  (when (> depth 64) (error "a value nested deeper than 64 lists"))
  (cond ((nil? v) "{\"t\":\"nil\"}")
        ((eq? v #t) "{\"t\":\"bool\",\"v\":true}")
        ((eq? v #f) "{\"t\":\"bool\",\"v\":false}")
        ((and (exact? v) (rational? v))
         (string-append "{\"t\":\"num\",\"n\":\"" (number->string (numerator v)) "\",\"d\":\"" (number->string (denominator v)) "\"}"))
        ((real? v) (string-append "{\"t\":\"float\",\"v\":\"" (number->string v) "\"}"))
        ((number? v) (error "a shape holds a real number, not a complex one" v))
        ((string? v) (string-append "{\"t\":\"str\",\"v\":" (%json-string v) "}"))
        ((symbol? v) (string-append "{\"t\":\"str\",\"v\":" (%json-string (symbol->string v)) "}"))
        ((char? v) (string-append "{\"t\":\"str\",\"v\":" (%json-string (string v)) "}"))
        ((list? v) (string-append "{\"t\":\"list\",\"items\":[" (%join (map (lambda (x) (%export x (+ depth 1))) v)) "]}"))
        ((vector? v) (%export (vector->list v) depth))
        ((record? v)
         (string-append "{\"t\":\"record\",\"entries\":["
                        (%join (map (lambda (k x) (string-append "[" (%export k (+ depth 1)) "," (%export x (+ depth 1)) "]"))
                                    (%record-keys v) (%record-values v)))
                        "]}"))
        ((pair? v) (error "a shape holds a List, not a pair whose end is not one" v))
        ((procedure? v) (error "a shape holds a value, not a procedure" v))
        (else (error "a shape holds a value, not this" v))))
