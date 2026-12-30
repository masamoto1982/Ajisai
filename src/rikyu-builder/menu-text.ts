// The words of Rikyu Builder's menus (src/rikyu-builder/SPECIFICATION.md):
// English, unless Japanese is chosen under Menu language. The English words
// are the keys, so a menu written in English reads the same whichever
// language is chosen until its Japanese is added, and `{name}` in a key is
// filled from the values given. The choice is the app's, kept in the
// browser between visits, not the workbook's.

export type MenuLanguage = 'en' | 'ja';
export const MENU_LANGUAGES: readonly MenuLanguage[] = ['en', 'ja'];
/** Each language named in itself, so it can be found from either. */
export const MENU_LANGUAGE_NAMES: Readonly<Record<MenuLanguage, string>> = { en: 'English', ja: '日本語' };

const LANGUAGE_KEY = 'rikyu-builder.menu-language';

const kept = (): MenuLanguage => {
    try {
        return globalThis.localStorage?.getItem(LANGUAGE_KEY) === 'ja' ? 'ja' : 'en';
    } catch {
        return 'en';
    }
};

let language: MenuLanguage = kept();

export const getMenuLanguage = (): MenuLanguage => language;

/** Speaks `next` from the next menu opened on, and keeps it for the next visit. */
export const setMenuLanguage = (next: MenuLanguage): void => {
    language = next;
    try {
        if (next === 'en') globalThis.localStorage?.removeItem(LANGUAGE_KEY);
        else globalThis.localStorage?.setItem(LANGUAGE_KEY, next);
    } catch {
        // A browser that keeps nothing still speaks the language until the page is left.
    }
};

/**
 * `english` in the menus' language, with each `{key}` filled from `values`.
 * A `context` tells apart one English word meaning two things (Fill, the
 * colour, and Fill, how an image fits), looked up as `context|english`.
 */
export const tr = (english: string, values?: Readonly<Record<string, string | number>>, context?: string): string => {
    const fill = (text: string): string => (values ? text.replace(/\{(\w+)\}/gu, (whole, key: string) => (key in values ? String(values[key]) : whole)) : text);
    if (language === 'en') return fill(english);
    const shown = fill((context !== undefined ? JA[`${context}|${english}`] : undefined) ?? JA[english] ?? english);
    spoken.set(shown, fill(english));
    return shown;
};

/** The English of each label `tr` has given in another language, so what reads the menus' items by their words reads them in any language. */
const spoken = new Map<string, string>();

/**
 * The English words a label `tr` gave stands for (`3 個のシェイプを削除` →
 * `Delete 3 shapes`), or the label itself: for code that tells the menus'
 * items apart by their words, as the panel's tools do.
 */
export const englishOf = (label: string): string => spoken.get(label) ?? label;

/** Whether the Japanese menus have words for `english` (in `context`): for the tests. */
export const hasJapanese = (english: string, context?: string): boolean =>
    (context !== undefined && `${context}|${english}` in JA) || english in JA;

/** The Japanese menus, by their English words. */
const JA: Readonly<Record<string, string>> = {
    // The menus' own names, read by assistive technology.
    Menu: 'メニュー',
    Shape: 'シェイプ',
    Line: '線',
    'New shape': '新しいシェイプ',
    Ops: '運用',
    Zoom: '表示の大きさ',
    Open: '開く',
    Sheets: 'シート',

    // Style.
    Fill: '塗りつぶし',
    'Fill colour': '塗りつぶしの色',
    'Line colour': '線の色',
    'Line width': '線の太さ',
    'Line style': '線の種類',
    'Text colour': '文字の色',
    'Text size': '文字の大きさ',
    Font: 'フォント',
    'Decimal places': '小数点以下の桁数',
    'Digit grouping': '桁区切り',
    'Text position': '文字の位置',
    None: 'なし',
    'No fill': '塗りなし',
    'No line': '線なし',
    White: '白',
    Black: '黒',
    Grey: 'グレー',
    Blue: '青',
    Green: '緑',
    Red: '赤',
    Orange: 'オレンジ',
    'Other…': 'その他の色…',
    Solid: '実線',
    Dashed: '破線',
    Dotted: '点線',
    'Dash-dot': '一点鎖線',
    Small: '小',
    Medium: '中',
    Large: '大',
    Emphasis: '強調',
    'Extra large': '特大',
    Mono: '等幅',
    Sans: 'ゴシック',
    Serif: '明朝',
    Rounded: '丸ゴシック',
    Automatic: '自動',
    '1 place': '1 桁',
    '{n} places': '{n} 桁',
    On: 'オン',
    Off: 'オフ',
    'Top left': '左上',
    'Top centre': '中央上',
    'Top right': '右上',
    'Middle left': '左中央',
    Centre: '中央',
    'Middle right': '右中央',
    'Bottom left': '左下',
    'Bottom centre': '中央下',
    'Bottom right': '右下',

    // Arranging.
    'New line': '新しい線',
    'A line between the two shapes, that shows how they stand and follows them': '2 つのシェイプを線でつなぎます。線は両者の関係を示し、動けばついていきます',
    'Align shapes': '整列',
    'Left edges': '左揃え',
    Centres: '左右中央揃え',
    'Right edges': '右揃え',
    'Top edges': '上揃え',
    Middles: '上下中央揃え',
    'Bottom edges': '下揃え',
    'Space evenly': '等間隔に配置',
    Across: '左右方向',
    Down: '上下方向',
    Turn: '回転',
    'Turn right 90°': '右に 90° 回転',
    'Turn left 90°': '左に 90° 回転',
    'Turn 180°': '180° 回転',
    'By an angle…': '角度を指定…',
    'Flip left to right': '左右反転',
    'Flip top to bottom': '上下反転',
    'Join shapes': 'シェイプの結合',
    'The shape furthest back takes the joined outline; the others are deleted': '最も背面のシェイプが結合した外形になり、ほかは削除されます',
    'Union (all they cover)': '合体（覆う範囲すべて）',
    'Overlap only': '重なりだけ',
    'Cut from the back one': '最背面から切り抜く',
    'Leave out the overlaps': '重なりを除く',
    Arrowheads: '矢印',
    'At the start': '始点',
    'At the end': '終点',
    'At both ends': '両端',
    'Put into {name}': '{name} に入れる',
    'Puts the chosen shapes inside {name}: they move with it, are seen only within it, and are written in its language': '選んだシェイプを {name} の中に入れます。{name} と一緒に動き、その中でだけ見え、その言語で書かれます',
    'Take out of {name}': '{name} から出す',
    'Take out': '外に出す',
    'Moves the chosen shapes out of the shape they are inside, onto what that shape lies on': '選んだシェイプを、入っているシェイプから出して、そのシェイプが載っている場所へ移します',
    Group: 'グループ化',
    Ungroup: 'グループ解除',
    Order: '重ね順',
    'Bring to front': '最前面へ',
    'Bring forward': '前面へ',
    'Send backward': '背面へ',
    'Send to back': '最背面へ',
    Outline: '外形',
    '1 corner': '角 1 個',
    '{n} corners': '角 {n} 個',
    '3 corners': '角 3 個',
    '4 corners': '角 4 個',
    Corners: '角の丸み',
    Sharp: '丸めない',
    'An ellipse has no corners to round': '楕円には丸める角がありません',
    'Every corner sharp': 'すべての角をとがらせます',
    'Every corner rounded by {n} pixels, the same on any outline': 'どの外形でも、すべての角を {n} ピクセル丸めます',

    // What a shape does.
    'Conditional style': '条件付き書式',
    'Choose one shape to give it a conditional style': '条件付き書式は、シェイプを 1 つだけ選んで付けます',
    'Show when': '表示する条件',
    'Choose one shape to decide when it is shown': '表示する条件は、シェイプを 1 つだけ選んで決めます',
    Effects: 'エフェクト',
    'Choose one shape to give it effects': 'エフェクトは、シェイプを 1 つだけ選んで付けます',
    Formula: '式',
    'Next value': '次の値',
    'Random seed': '乱数の種',
    'Undo takes back': '元に戻す対象',
    'A person\'s use': '人の操作',
    'Every move': 'すべての動き',
    'Whether undo takes back each move a clock or keys make, or only a person\'s use of an input (a clock\'s run is one step once it stops)': '元に戻すとき、クロックやキーが起こした動きも一つずつ戻すか、入力への人の操作だけを戻すか（クロックの実行は、止まると 1 ステップになります）',
    'Saved value': '保存する値',
    'Its start': '始めの値',
    'As it is': '今の値',
    'Whether the workbook saves the value a clock or keys moved this state on to, or only its start': 'クロックやキーがこの状態を進めた先の値をワークブックに保存するか、始めの値だけを保存するか',
    Moves: '進み方',
    'In its wave': '自分の波で',
    'After the others settle': 'ほかが落ち着いてから',
    'Whether it moves on in its wave, reading the other states as they were, or once every other state of the use has moved, reading what they settled to': '自分の波で、ほかの状態をそれまでの値で読んで進むか、その操作でほかの状態がすべて進んだあとに、落ち着いた値を読んで進むか',
    'Start clock': 'クロックを動かす',
    'Stop clock': 'クロックを止める',
    'Step one tick': '1 ティック進める',
    'Stop the clock first': '先にクロックを止めてください',
    'Moves the clock on by one tick': 'クロックを 1 ティック進めます',
    'Count from 0': '0 から数え直す',
    'Make a Word of this formula…': 'この式を Word にする…',
    Validation: '入力規則',
    'Choose one shape to give it a validation': '入力規則は、シェイプを 1 つだけ選んで付けます',
    Refuse: '拒否',
    Warn: '警告',
    Kind: '種類',
    Value: '値',
    Text: 'テキスト',
    Checkbox: 'チェックボックス',
    Dropdown: 'ドロップダウン',
    Button: 'ボタン',
    Slider: 'スライダー',
    Knob: 'ツマミ',
    'XY pad': 'XY パッド',
    Board: '盤',
    'Checkered board': '市松模様の盤',
    Drawing: '手描き',
    Table: '表',
    State: '状態',
    Clock: 'クロック',
    Keys: 'キー',
    'Serial port': 'シリアルポート',
    'Background image': '背景画像',
    'Choose image…': '画像を選ぶ…',
    'Remove image': '画像を外す',
    'image fit|Stretch': '引き伸ばす',
    'image fit|Fit': '全体を収める',
    'image fit|Fill': '隙間なく覆う',

    // Editing.
    Cut: '切り取り',
    Copy: 'コピー',
    Paste: '貼り付け',
    'Copy exact value': '厳密な値をコピー',
    'Copies the shape\'s value written exactly, every digit, as its language writes it': 'シェイプの値を、その言語の書き方で、すべての桁まで厳密にコピーします',
    'Clear contents': '中身を消去',
    'Empties the shape: its formula or text, a tick, a choice': 'シェイプを空にします（式や文字、チェック、選択）',
    'Fills the canvas with the shape, as a sheet: only the shapes inside it show, and what you make or paste goes into it': 'シェイプをシートのようにキャンバスいっぱいに開きます。中のシェイプだけが見え、作ったものや貼り付けたものはその中に入ります',
    'Turn over': '裏返す',
    'Shows the shape\'s back, as a sheet\'s: its name, which way it stands, its language, Print and Delete': 'シートと同じように、シェイプの裏面（名前、向き、言語、印刷、削除）を表示します',
    'Duplicate shape': 'シェイプを複製',
    'Duplicate {n} shapes': '{n} 個のシェイプを複製',
    'Delete shape': 'シェイプを削除',
    'Delete {n} shapes': '{n} 個のシェイプを削除',
    'Delete line': '線を削除',
    'Delete {n} lines': '{n} 本の線を削除',
    'The List of options is empty': '選択肢のリストが空です',

    // The canvas.
    'Press one shape, then another: a line joins them': 'シェイプを 1 つ押し、続けて別のシェイプを押すと、線でつながります',
    'Turn {name} over': '{name} を裏返す',
    'Show names': '名前を表示',
    'Shows each shape\'s name outside its top-left corner, printed while shown': '各シェイプの名前を左上の角の外に表示します。表示中は印刷にも出ます',
    'Show grid': '方眼を表示',
    'Grid paper under the shapes: a dot where shapes snap, a dotted line every 4 squares, a pale line every 8; printed while shown': 'シェイプの下に方眼紙を敷きます。シェイプが吸着する点、4 マスごとの点線、8 マスごとの薄い線。表示中は印刷にも出ます',
    'Ops mode': '運用モード',
    'Shapes are used and typed into, never moved, and choosing one blurs nothing': 'シェイプを使って入力するだけで、動かしません。選んでもほかはぼやけません',
    'Dev mode': '開発モード',
    'Shapes are drawn, moved and arranged again': 'シェイプをまた描き、動かし、並べられるようにします',
    'Go to sheet': 'シートへ移動',
    'Menu language': 'メニューの言語',
    Undo: '元に戻す',
    Redo: 'やり直す',

    // The sheet's place and the zoom.
    '1 shape': 'シェイプ 1 個',
    '{n} shapes': 'シェイプ {n} 個',
    '; a clock runs on it': '、クロックが動いています',
    'Whole page': 'ページ全体',
    'The whole page in sight, drawn smaller where the canvas is smaller': 'ページ全体が見えるようにします。キャンバスが小さければ小さく描きます',
    'Fit width': '幅に合わせる',
    'The page as wide as the canvas, its letters larger on a large screen; the canvas scrolls down': 'ページをキャンバスの幅に合わせます。大きな画面では文字も大きくなり、キャンバスは縦にスクロールします',
    'Actual size': '実寸',
    'The page at its own size, 100%': 'ページを実際の大きさ（100%）で表示します',
    'The whole sheet': 'シート全体',
    'Stop clocks on {name}': '{name} のクロックを止める',
    'Stops {names}': '{names} を止めます',
    'Add sheet': 'シートを追加',
    'Turn back over': '表に戻す',

    // The panel's tools, which lay the menus' items out as buttons.
    Edit: '編集',
    Make: '作成',
    Arrange: '配置',
    Style: 'スタイル',
    Sheet: 'シート',
    Duplicate: '複製',
    Delete: '削除',
    'Space across': '左右に等間隔',
    'Space down': '上下に等間隔',
    'Turn sheet over': 'シートを裏返す',
    'Choose a shape on the Sheet to style and arrange it here.': 'シートでシェイプを選ぶと、ここでスタイルや配置を変えられます。'
};
