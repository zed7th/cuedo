// 单独打包展示页，生成可离线打开的 HTML，不改动业务应用的构建入口。
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const root = import.meta.dirname;
const result = await build({
  root,
  configFile: false,
  envDir: false,
  plugins: [tailwindcss()],
  resolve: { alias: { '@': resolve(root, '../src') } },
  build: {
    write: false,
    rolldownOptions: {
      input: resolve(root, 'main.tsx'),
      output: { codeSplitting: false },
      onwarn(warning, warn) {
        if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') warn(warning);
      },
    },
    cssCodeSplit: false,
  },
});
const files = result.output;
const js = files.find((file) => file.isEntry);
const css = files.find((file) => file.fileName.endsWith('.css'));
if (!js || !css || files.length !== 2) throw new Error('预览文件未完整内联');
const icon = await readFile(resolve(root, '../src/assets/cuedo.svg'), 'base64');
const html = (await readFile(resolve(root, 'index.html'), 'utf8'))
  .replace('../src/assets/cuedo.svg', 'data:image/svg+xml;base64,' + icon)
  .replace('</head>', () => '<style>' + css.source + '</style></head>')
  .replace(
    '<script type="module" src="./main.tsx"></script>',
    () => '<script type="module">' + js.code.replaceAll('</script', '<\\/script') + '</script>',
  );
await mkdir(resolve(root, 'dist'), { recursive: true });
await writeFile(resolve(root, 'dist/CueDo-Light.html'), html);
