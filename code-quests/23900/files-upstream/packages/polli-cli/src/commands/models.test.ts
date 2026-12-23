import { afterEach, expect, it, vi } from "vitest";
import { setOutputMode } from "../lib/output.js";
import { modelsCommand } from "./models.js";

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setOutputMode("human");
});

it("passes filters to /models and matches --type on category", async () => {
    // gpt-audio outputs audio but is a text model.
    const gptAudio = {
        name: "openai/gpt-audio-mini",
        category: "text",
        output_modalities: ["audio", "text"],
    };
    const fetch = vi
        .fn()
        .mockResolvedValue(
            Response.json([{ name: "flux", category: "image" }, gptAudio]),
        );
    vi.stubGlobal("fetch", fetch);
    const write = vi
        .spyOn(process.stdout, "write")
        .mockImplementation(() => true);
    setOutputMode("json");

    await modelsCommand.parseAsync(
        [
            "audio",
            "--source",
            "official",
            "--reliability",
            "all",
            "--type",
            "text",
        ],
        { from: "user" },
    );

    expect(String(fetch.mock.calls[0][0])).toMatch(
        /\/models\?query=audio&source=official&reliability=all$/,
    );
    expect(JSON.parse(String(write.mock.calls[0][0]))).toEqual([gptAudio]);
});

it("filters stats by the searchable catalog and model category", async () => {
    const rows = [
        {
            model: "video-model",
            event_type: "generate.image",
            total_requests: 10,
            is_rollup: true,
        },
        {
            model: "image-model",
            event_type: "generate.image",
            total_requests: 10,
            is_rollup: true,
        },
    ];
    const fetch = vi.fn(async (url: string) =>
        String(url).includes("/models/status")
            ? Response.json({ data: rows })
            : Response.json([{ name: "video-model", category: "video" }]),
    );
    vi.stubGlobal("fetch", fetch);
    const write = vi
        .spyOn(process.stdout, "write")
        .mockImplementation(() => true);
    setOutputMode("json");
    await modelsCommand.parseAsync(
        ["waterfall", "--stats", "--type", "video", "--source", "official"],
        { from: "user" },
    );
    expect(JSON.parse(String(write.mock.calls[0][0]))).toEqual([rows[0]]);
    // Stats lookups include models that fail health checks by default.
    expect(fetch.mock.calls.map(([url]) => String(url))).toContainEqual(
        expect.stringMatching(
            /\/models\?query=waterfall&source=official&reliability=all$/,
        ),
    );
});

it("labels video model health rows as video, not their image event type", async () => {
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) =>
            String(url).includes("/models/status")
                ? Response.json({
                      data: [
                          {
                              model: "example-video-model",
                              event_type: "generate.image",
                              total_requests: 10,
                              is_rollup: 1,
                          },
                      ],
                  })
                : Response.json([
                      { name: "example-video-model", category: "video" },
                  ]),
        ),
    );
    const write = vi
        .spyOn(process.stdout, "write")
        .mockImplementation(() => true);
    setOutputMode("human");
    await modelsCommand.parseAsync(["--stats", "--type", "video"], {
        from: "user",
    });
    expect(write.mock.calls.flat().join("")).toMatch(
        /example-video-model\s+video\s+10/,
    );
});

it("--quest-credit keeps only models quest credit can pay for and composes with --type and --json", async () => {
    const freeImage = { name: "zimage", category: "image" };
    const paidImage = {
        name: "paid-image",
        category: "image",
        paid_only: true,
    };
    const freeText = { name: "openai/gpt-5.4-nano", category: "text" };
    const fetch = vi.fn(async (_url: string) =>
        Response.json([freeImage, paidImage, freeText]),
    );
    vi.stubGlobal("fetch", fetch);
    const write = vi
        .spyOn(process.stdout, "write")
        .mockImplementation(() => true);
    setOutputMode("json");

    await modelsCommand.parseAsync(
        ["image", "--type", "image", "--quest-credit"],
        { from: "user" },
    );

    expect(String(fetch.mock.calls[0][0])).toMatch(/\/models\?query=image$/);
    expect(JSON.parse(String(write.mock.calls[0][0]))).toEqual([freeImage]);

    write.mockClear();
    await modelsCommand.parseAsync(["--quest-credit"], { from: "user" });
    expect(String(fetch.mock.calls[1][0])).toMatch(/\/models\?$/);
    expect(JSON.parse(String(write.mock.calls[0][0]))).toEqual([
        freeImage,
        freeText,
    ]);
});

it("--quest-credit keeps only quest models when combined with --voices", async () => {
    const fetch = vi.fn(async (_url: string) =>
        Response.json([
            { name: "tts-free", category: "audio", voices: ["alloy"] },
            {
                name: "tts-paid",
                category: "audio",
                voices: ["alloy"],
                paid_only: true,
            },
        ]),
    );
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    setOutputMode("json");

    await modelsCommand.parseAsync(
        ["--type", "audio", "--voices", "--quest-credit"],
        { from: "user" },
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toMatch(/\/models\?$/);
});

it("--quest-credit narrows --stats to models quest credit can pay for", async () => {
    const rows = [
        {
            model: "free-image",
            event_type: "generate.image",
            total_requests: 10,
            is_rollup: true,
        },
        {
            model: "paid-image",
            event_type: "generate.image",
            total_requests: 10,
            is_rollup: true,
        },
    ];
    const fetch = vi.fn(async (url: string) =>
        String(url).includes("/models/status")
            ? Response.json({ data: rows })
            : Response.json([
                  { name: "free-image", category: "image" },
                  {
                      name: "paid-image",
                      category: "image",
                      paid_only: true,
                  },
              ]),
    );
    vi.stubGlobal("fetch", fetch);
    const write = vi
        .spyOn(process.stdout, "write")
        .mockImplementation(() => true);
    setOutputMode("json");

    await modelsCommand.parseAsync(["--stats", "--quest-credit"], {
        from: "user",
    });

    expect(fetch.mock.calls.map(([url]) => String(url))).toContainEqual(
        expect.stringMatching(/\/models\?reliability=all$/),
    );
    expect(JSON.parse(String(write.mock.calls[0][0]))).toEqual([rows[0]]);
});

it("--help documents --quest-credit", () => {
    expect(modelsCommand.helpInformation()).toContain("--quest-credit");
});
