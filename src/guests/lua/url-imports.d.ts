// A file imported with `?url` is its URL, which Vite serves it at.
declare module '*?url' {
    const url: string;
    export default url;
}
