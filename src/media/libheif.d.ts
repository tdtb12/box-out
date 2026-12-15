// libheif-js ships types only for its default entry; the WASM bundle has the same API.
declare module "libheif-js/wasm-bundle" {
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    display(target: ImageData, done: (out: ImageData | null) => void): void;
    free?(): void;
  }
  const libheif: { HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] } };
  export default libheif;
}
