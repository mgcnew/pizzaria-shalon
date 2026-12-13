import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), insert: vi.fn(), single: vi.fn() }));
vi.mock("@/infrastructure/supabase/server", () => ({
  getSupabaseServerClient: async () => ({
    storage: { from: () => ({ upload: mocks.upload, remove: mocks.remove }) },
    from: () => ({ insert: mocks.insert }),
  }),
}));
vi.mock("@/application/auth/sessao", () => ({ obterSessaoInterna: async () => ({ appUserId: "operador" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
import { enviarImagem } from "@/application/midia/imagem";

async function formulario() {
  const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: "red" } }).png().toBuffer();
  const form = new FormData();
  form.set("arquivo", new File([new Uint8Array(bytes)], "pizza.png", { type: "image/png" }));
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.upload.mockResolvedValue({ error: null });
  mocks.remove.mockResolvedValue({ error: null });
  mocks.single.mockResolvedValue({ data: { id: "nova-foto" }, error: null });
  mocks.insert.mockReturnValue({ select: () => ({ single: mocks.single }) });
});

describe("publicação segura das fotos", () => {
  it("só registra a imagem depois de enviar as quatro versões", async () => {
    mocks.insert.mockImplementation(() => {
      expect(mocks.upload).toHaveBeenCalledTimes(4);
      return { select: () => ({ single: mocks.single }) };
    });
    expect(await enviarImagem({}, await formulario())).toEqual({ ok: "Imagem enviada." });
    expect(mocks.remove).not.toHaveBeenCalled();
    for (const call of mocks.upload.mock.calls) {
      expect(call[2]).toMatchObject({ cacheControl: "31536000", upsert: false });
    }
  });

  it("remove os arquivos novos e não publica referência se uma miniatura falhar", async () => {
    mocks.upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { name: "StorageError" } });
    expect(await enviarImagem({}, await formulario())).toHaveProperty("erro");
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    const arquivos = mocks.remove.mock.calls[0]![0] as string[];
    expect(arquivos).toHaveLength(4);
    expect(arquivos[0]).toEqual(mocks.upload.mock.calls[0]![0]);
  });

  it("remove todas as versões se o registro no banco falhar", async () => {
    mocks.single.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await enviarImagem({}, await formulario())).toHaveProperty("erro");
    expect(mocks.upload).toHaveBeenCalledTimes(4);
    expect(mocks.remove.mock.calls[0]![0]).toHaveLength(4);
  });
});
