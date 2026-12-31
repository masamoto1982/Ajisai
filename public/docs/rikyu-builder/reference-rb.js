// Rikyu Builder Reference: each sample's 「Rikyu Builderで開く」 link carries
// the sample as a workbook file, which the app opens as a project of its own
// (src/gui/gui-application.ts: RIKYU_SAMPLE_HASH_MARKER). The shared page
// behaviour (pages, swipes, footer year) is ../reference.js, loaded too.
//
// A sample is a <div class="sample"> whose table lists its shapes, one row a
// shape: the first cell its name, the second its kind's word, the third its
// formula (<code class="f">; none for a table typed into), and, for a state, its Next
// value (<code class="next">). The row may say where the shape lies and how
// large it is, in squares of 8 pixels (data-at="x,y", data-size="w,h"),
// which sheet it is on (data-sheet), its kind (data-kind) and, for a
// checkbox, whether it starts ticked (data-checked). The sample may name its
// language (data-language, Ajisai unless told), and hold the shared code in a
// <pre class="shared-code">. Shapes not placed are laid out in rows of four.
(function () {
    var SQUARE = 8;
    var DEFAULT_SIZE = [20, 6];

    var STYLE = {
        fill: 'white', line: 'grey-3', lineWidth: 1, lineStyle: 'solid',
        textColor: 'black', textSize: 2, font: 'mono', places: null, grouping: false
    };

    function pair(text, fallback) {
        if (!text) return fallback;
        var parts = text.split(',').map(function (each) { return Number(each.trim()); });
        return parts.length === 2 && parts.every(isFinite) ? parts : fallback;
    }

    function shapeOf(row, index) {
        var cells = row.querySelectorAll('td');
        var name = cells[0] ? cells[0].textContent.trim() : '';
        var formulaCode = row.querySelector('code.f');
        var text = formulaCode ? formulaCode.textContent : '';
        // With no kind, the cell is told text from formula as one typed is.
        var kind = row.getAttribute('data-kind');
        var size = pair(row.getAttribute('data-size'), DEFAULT_SIZE);
        var at = pair(row.getAttribute('data-at'), [4 + (index % 4) * 24, 6 + Math.floor(index / 4) * 10]);
        var cell = kind ? { kind: kind, text: text } : { text: text };
        if (kind === 'checkbox') cell.checked = row.getAttribute('data-checked') === 'true';
        if (kind === 'checkered') { cell.kind = 'board'; cell.checkered = true; }
        if (kind === 'drawing') { cell.kind = 'board'; cell.drawing = true; }
        if (kind === 'table') {
            var grid = row.getAttribute('data-table');
            cell.table = grid ? JSON.parse(grid) : [];
        }
        var shape = {
            name: name,
            x: at[0] * SQUARE,
            y: at[1] * SQUARE,
            columns: size[0],
            rows: size[1],
            corners: Number(row.getAttribute('data-corners') || 4),
            align: { across: 'center', down: 'middle' },
            style: STYLE,
            cell: cell
        };
        var next = row.querySelector('code.next');
        if (next) shape.next = next.textContent;
        var still = row.getAttribute('data-still');
        if (still) shape.still = still.split(',');
        var rules = row.getAttribute('data-rules');
        if (rules) shape.rules = JSON.parse(rules);
        var showWhen = row.getAttribute('data-show-when');
        if (showWhen) shape.showWhen = showWhen;
        var check = row.getAttribute('data-check');
        if (check) shape.check = JSON.parse(check);
        var effects = row.getAttribute('data-effects');
        if (effects) shape.effects = JSON.parse(effects);
        return { sheet: row.getAttribute('data-sheet') || 'Sheet1', shape: shape };
    }

    function workbookOf(sample) {
        var language = sample.getAttribute('data-language') || 'Ajisai';
        var sheets = [];
        var byName = {};
        var rows = sample.querySelectorAll('.ref-table tbody tr');
        Array.prototype.forEach.call(rows, function (row, index) {
            var placed = shapeOf(row, index);
            if (!byName[placed.sheet]) {
                byName[placed.sheet] = {
                    name: placed.sheet, x: 0, y: 0, columns: 138, rows: 98, corners: 4,
                    align: { across: 'center', down: 'middle' }, style: STYLE, cell: null,
                    language: language, children: []
                };
                sheets.push(byName[placed.sheet]);
            }
            byName[placed.sheet].children.push(placed.shape);
        });
        var book = { showNames: true, children: sheets };
        var shared = sample.querySelector('pre.shared-code');
        if (shared) {
            book.libraries = {};
            book.libraries[language] = shared.textContent.replace(/^\n+|\s+$/g, '');
        }
        if (sample.getAttribute('data-ops') === 'true') book.using = true;
        return {
            format: 'rikyu-builder-workbook',
            version: 2,
            book: { format: 2, grid: SQUARE, book: book, shown: [sheets.length > 0 ? sheets[0].name : 'Sheet1'] }
        };
    }

    document.querySelectorAll('.js-open-rikyu').forEach(function (link) {
        var sample = link.closest('.sample');
        if (!sample) return;
        var name = sample.getAttribute('data-name') || 'sample';
        var file = JSON.stringify(workbookOf(sample));
        link.setAttribute('href', '../../../index.html#book=' + encodeURIComponent(file) + '&name=' + encodeURIComponent(name));
    });
})();
