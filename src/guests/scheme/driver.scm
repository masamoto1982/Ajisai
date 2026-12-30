;; The guest's own side of Rikyu Builder's Scheme guest, evaluated once when
;; the engine starts, in an environment no formula reaches. It works a
;; formula out in the sandbox, an environment of R7RS-small's pure parts
;; (no files, ports, clock, eval or process), SRFI 1 (lists), SRFI 95
;; (sort) and (rikyu builder), every binding made immutable so no formula
;; changes what another finds; and writes the value as JSON in the form
;; every guest shares (src/rikyu-builder/guest-language.ts).

(define (%lock! e)
  (when e
    (for-each (lambda (n) (let ((c (env-cell e n))) (if c (make-immutable! c)))) (env-exports e))
    (make-immutable! e)
    (%lock! (env-parent e))))

(define %sandbox
  (environment '(except (scheme base) make-vector make-string make-list apply expt)
               '(scheme char) '(scheme cxr) '(scheme inexact) '(scheme complex)
               '(scheme case-lambda) '(scheme lazy)
               '(except (srfi 1) iota make-list) '(srfi 95)
               '(except (rikyu builder) %export %set-random! %key %biggest)))
(%lock! %sandbox)

;; Every form `text` holds, in order; a mistake in reading it is raised.
(define (%read-all text)
  (let ((port (open-input-string text)))
    (let loop ((forms '()))
      (let ((form (read port)))
        (if (eof-object? form) (reverse forms) (loop (cons form forms)))))))

(define (%message e)
  (cond ((error-object? e)
         (let ((out (open-output-string)) (irritants (error-object-irritants e)))
           (write-string (let ((m (error-object-message e))) (if (string? m) m (let ((o (open-output-string))) (write m o) (get-output-string o)))) out)
           (unless (null? irritants)
             (write-string ":" out)
             (for-each (lambda (x) (write-char #\space out) (write x out)) irritants))
           (get-output-string out)))
        (else
         (let ((out (open-output-string)))
           (write-string "raised " out)
           (write e out)
           (get-output-string out)))))

(define-syntax %catching
  (syntax-rules ()
    ((_ body ...) (guard (e (#t (string-append "!" (%message e)))) body ...))))

;; Text too long for one call arrives in pieces (scheme-guest.ts,
;; `argument`): the text of a call sits on WebAssembly's stack, which is
;; 64 KB in all, so a large value, formula or shared code is handed over a
;; piece at a time under a slot number, then taken whole as one string.
(define %pieces (make-hash-table eqv?))
(define (rikyu-give slot first? piece)
  (hash-table-set! %pieces slot (cons piece (if first? '() (hash-table-ref/default %pieces slot '()))))
  "")
(define (rikyu-take slot)
  (let ((pieces (reverse (hash-table-ref/default %pieces slot '()))))
    (hash-table-delete! %pieces slot)
    (let ((out (open-output-string)))
      (for-each (lambda (piece) (write-string piece out)) pieces)
      (get-output-string out))))

;; A large hand-over is read here, before the formula runs, so reading what
;; the shapes hold never counts against the formula's own steps: rikyu-run
;; then takes it in place of the text.
(define %given #f)
(define (rikyu-read-given slot)
  ;; Read straight from the pieces, never joined: a string of megabytes is more than the heap gives at once.
  (let ((pieces (reverse (hash-table-ref/default %pieces slot '()))))
    (hash-table-delete! %pieces slot)
    (set! %given (read (make-generated-input-port
                        (lambda () (if (null? pieces) #f (let ((piece (car pieces))) (set! pieces (cdr pieces)) piece))))))
    ""))

(define (rikyu-check text) (%catching (%read-all text) ""))

;; The workbook's shared code: definitions every formula may use. It runs
;; afresh for each formula, ahead of the shapes it reads, so a definition
;; cannot read a shape and no formula changes what another finds. It is
;; compiled once, into a procedure that runs it and gives what it defines;
;; shared code that defines syntax, which is no value to hand over, is
;; instead written ahead of each formula.
(define %library '())
(define %library-names '())
(define %library-run (lambda () '()))
(define %spliced #f)
(define %compiled (make-hash-table equal?))

;; The names `forms` define at their top, or #f if one of them defines syntax.
(define (%defined forms)
  (let loop ((forms forms) (names '()))
    (if (null? forms)
        (delete-duplicates (reverse names))
        (let ((form (car forms)))
          (cond ((not (pair? form)) (loop (cdr forms) names))
                ((memq (car form) '(define-syntax define-library import)) #f)
                ((eq? (car form) 'begin) (let ((inner (%defined (cdr form)))) (and inner (loop (cdr forms) (append (reverse inner) names)))))
                ((and (eq? (car form) 'define) (pair? (cdr form)))
                 (let find ((target (cadr form)))
                   (cond ((symbol? target) (loop (cdr forms) (cons target names)))
                         ((pair? target) (find (car target)))
                         (else (loop (cdr forms) names)))))
                ((and (eq? (car form) 'define-values) (pair? (cdr form)))
                 (let collect ((f (cadr form)) (names names))
                   (cond ((symbol? f) (loop (cdr forms) (cons f names)))
                         ((pair? f) (collect (cdr f) (if (symbol? (car f)) (cons (car f) names) names)))
                         (else (loop (cdr forms) names)))))
                ((and (eq? (car form) 'define-record-type) (>= (length form) 4))
                 (let* ((type (cadr form)) (ctor (caddr form)) (pred (cadddr form))
                        (fields (append-map (lambda (f) (if (pair? f) (filter symbol? (cdr f)) '())) (cddddr form))))
                   (loop (cdr forms) (append (reverse (filter symbol? (list type (if (pair? ctor) (car ctor) ctor) pred))) (reverse fields) names))))
                (else (loop (cdr forms) names)))))))

(define (rikyu-set-library text)
  (%catching
   (hash-table-walk %compiled (lambda (k v) (hash-table-delete! %compiled k)))
   (set! %library '())
   (set! %library-names '())
   (set! %library-run (lambda () '()))
   (set! %spliced #f)
   (let* ((forms (%read-all text)) (names (%defined forms)))
     (set! %library forms)
     (if names
         (begin
           (set! %library-names names)
           (set! %library-run (eval `(lambda () ,@forms (list ,@names)) %sandbox)))
         (set! %spliced #t)))
   ""))

;; A value as Rikyu Builder hands it over (scheme-guest.ts, schemeDatum):
;; numbers, strings and truth values as themselves, a List as a list, and
;; #(n) for NIL, #(f n/d) for a float, #(r key value …) for a Record.
(define (%import d)
  (cond ((vector? d)
         (case (vector-ref d 0)
           ((n) nil)
           ((f) (inexact (vector-ref d 1)))
           ((r) (apply record (map %import (cdr (vector->list d)))))
           (else (error "not a value Rikyu Builder hands over" d))))
        ;; A loop, not map: a long List would grow the VM's stack an element at a time.
        ((pair? d) (let loop ((d d) (out '())) (if (pair? d) (loop (cdr d) (cons (%import (car d)) out)) (reverse out))))
        (else d)))

(define %unspecified (if #f #f))

;; The procedure a formula is compiled to, given its shapes' names in order: cached.
(define (%procedure text names)
  (let ((key (cons text names)))
    (or (hash-table-ref/default %compiled key #f)
        (let* ((forms (%read-all text))
               (_ (when (null? forms) (error "nothing to work out")))
               (body `(lambda ,names (call-with-values (lambda () (let () ,@forms)) list)))
               (proc (eval (if %spliced
                               `(lambda () (let () ,@%library ,body))
                               `(lambda ,%library-names ,body))
                           %sandbox)))
          (when (> (hash-table-size %compiled) 4096)
            (hash-table-walk %compiled (lambda (k v) (hash-table-delete! %compiled k))))
          (hash-table-set! %compiled key proc)
          proc))))

;; `given`: the text of a list ((name . value) ...), each a shape's value under the name the formula writes;
;; or #f, for the list rikyu-read-given has just read.
(define (rikyu-run text given random?)
  (%catching
   (let* ((pairs (if given (read (open-input-string given)) (let ((read-before %given)) (set! %given #f) read-before)))
          (names (map car pairs))
          (arguments (map (lambda (p) (%import (cdr p))) pairs))
          (proc (%procedure text names)))
     (%set-random! (and random? %rikyu-random))
     (let ((results (dynamic-wind
                     (lambda () #f)
                     (lambda () (apply (apply proc (if %spliced '() (%library-run))) arguments))
                     (lambda () (%set-random! #f)))))
       (cond ((not (= (length results) 1))
              (string-append "!A shape holds one value; this formula gives " (number->string (length results))))
             ((eq? (car results) %unspecified) (%export nil 0))
             (else (%export (car results) 0)))))))

;; Every name the sandbox gives a formula, one line each: what no shape may be named.
(define (rikyu-words)
  (let loop ((e %sandbox) (out '()))
    (if e
        (loop (env-parent e) (append (map symbol->string (env-exports e)) out))
        (let ((port (open-output-string)))
          (for-each (lambda (name) (write-string name port) (newline port)) out)
          (get-output-string port)))))
