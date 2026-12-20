// A file imported with `?raw` is its text, which Vite inlines.
declare module '*?raw' {
    const text: string;
    export default text;
}
