import { readFile } from "node:fs/promises";
import path from "node:path";
import ApprovedFrontend from "./approved-frontend";

export default async function Home() {
  // The portable export is the design source. Its old sample script is never run.
  const html = await readFile(path.join(process.cwd(), "design/dist/index.html"), "utf8");
  const styles = html.match(/<style>([\s\S]*?)<\/style>/)![1];
  const body = html.match(/<body>([\s\S]*?)<script>/)![1]
    .replace("Plus TikTok, Vimeo, and direct media links.", "Plus approved direct media links.")
    .replace("About this preview", "About")
    .replaceAll('id="download"', 'id="icon-download"')
    .replaceAll('href="#download"', 'href="#icon-download"');
  return <>
    <style dangerouslySetInnerHTML={{ __html: styles }} />
    <ApprovedFrontend markup={body} />
  </>;
}
