import { Capacitor, registerPlugin } from "@capacitor/core";

type File_ = { name: string; content: string };
export const native = Capacitor.isNativePlatform();
export const Folder = registerPlugin<{
  get(): Promise<{ name: string }>;
  pick(): Promise<{ uri: string; name: string; files: File_[] }>;
  use(o: { uri: string }): Promise<void>;
  write(o: { files: File_[] }): Promise<void>;
}>("Folder");
