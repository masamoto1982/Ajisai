;; Chart code from Rikyu Builder (Add chart code): yours to change.

;; (nice-step max n): the step of 1, 2 or 5 times a power of ten that marks 0 to max in at most n steps.
(define (nice-step max n)
  (if (nil? max)
      nil
      (let ((max (if (<= max 0) 1 max)))
        (let loop ((k -9) (ms '(1 2 5)))
          (cond ((> k 15) nil)
                ((null? ms) (loop (+ k 1) '(1 2 5)))
                ((<= (/ max (* (car ms) (expt 10 k))) n) (* (car ms) (expt 10 k)))
                (else (loop k (cdr ms))))))))

;; The axes, grid and value labels of a chart 400 by 240 whose values reach top in steps of step.
(define (chart-axes top step)
  (let* ((places (cond ((>= step 1) 0) ((>= step 1/10) 1) (else 2)))
         (marks (iota (+ (exact (round (/ top step))) 1)))
         (ys (map (lambda (i) (- 216 (* i step (/ 208 top)))) marks))
         (texts (map (lambda (i) (number-text (* i step) places)) marks)))
    (list (record 'rect (list 48 ys 344 0) 'line "grey-2")
          (record 'text texts 'at (list 44 ys) 'align "right" 'fill "grey-4")
          (record 'path (list 48 8 48 216 392 216) 'line "grey-4"))))

;; The top of the chart and its step, for the values (nil left out), from 0 up.
(define (chart-top vals)
  (let* ((highest (fold (lambda (v m) (if (and (not (nil? v)) (> v m)) v m)) 0 vals))
         (step (nice-step highest 5)))
    (values (max (* (ceiling (/ highest step)) step) step) step)))

;; (bar-chart values labels): a bar for each value (nil as none), its label under it (labels may be nil).
(define (bar-chart vals labels)
  (let-values (((top step) (chart-top vals)))
    (let* ((n (length vals))
           (w (/ 344 (max n 1)))
           (hs (map (lambda (v) (* (if (nil? v) 0 v) (/ 208 top))) vals))
           (xs (map (lambda (i) (+ 48 (* i w) (/ w 10))) (iota n)))
           (lx (map (lambda (i) (+ 48 (* (+ i 1/2) w))) (iota n))))
      (append (list (record 'view (list 400 240))
                    (chart-axes top step)
                    (record 'rect (list xs (map (lambda (h) (- 216 h)) hs) (* w 4/5) hs) 'fill "blue-3"))
              (if (nil? labels) '() (list (record 'text labels 'at (list lx 228))))))))

;; (line-chart values labels): a line through the values, broken where one is nil, its labels under it.
(define (line-chart vals labels)
  (let-values (((top step) (chart-top vals)))
    (let* ((n (length vals))
           (w (/ 344 (max n 1)))
           (lx (map (lambda (i) (+ 48 (* (+ i 1/2) w))) (iota n))))
      ;; Each run of values between nils is one path.
      (let loop ((vs vals) (xs lx) (run-x '()) (run-y '()) (paths '()))
        (define (finish)
          (if (null? run-x) paths
              (cons (record 'path (list (reverse run-x) (reverse run-y)) 'line "blue-4" 'width 2) paths)))
        (cond ((null? vs)
               (append (list (record 'view (list 400 240)) (chart-axes top step))
                       (reverse (finish))
                       (if (nil? labels) '() (list (record 'text labels 'at (list lx 228))))))
              ((nil? (car vs)) (loop (cdr vs) (cdr xs) '() '() (finish)))
              (else (loop (cdr vs) (cdr xs) (cons (car xs) run-x) (cons (- 216 (* (car vs) (/ 208 top))) run-y) paths)))))))

;; (meter value low high places): a bar filled from low to high as far as value, written under it with places places.
(define (meter value low high places)
  (let ((w (* 200 (min 1 (max 0 (/ (- value low) (- high low)))))))
    (list (record 'view (list 200 48))
          (record 'rect (list 0 4 200 24) 'fill "grey-1" 'line "grey-3")
          (record 'rect (list 0 4 w 24) 'fill "blue-3")
          (record 'text (number-text value places) 'at (list 100 40)))))
