import { formatCount } from "@pollinations/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    discordDrawerLabel,
    discordOnlineLabel,
    githubStarsLabel,
    SiteHeader,
} from "./SiteHeader";

const hooks = vi.hoisted(() => ({
    state: [] as unknown[],
    position: 0,
}));
vi.mock("react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react")>()),
    useState: (initial: unknown) => {
        const index = hooks.position++;
        if (!(index in hooks.state)) hooks.state[index] = initial;
        return [
            hooks.state[index],
            (next: unknown) => (hooks.state[index] = next),
        ];
    },
}));
vi.mock("@tanstack/react-router", () => ({
    Link: "a",
    useRouterState: () => "/apps",
}));
const community = vi.hoisted(() => ({
    discordOnline: null as number | null,
    repoStars: null as number | null,
}));
vi.mock("../../data/community", () => ({
    useDiscordPresence: () => ({ data: community.discordOnline }),
    useRepoStars: () => ({ data: community.repoStars }),
}));
vi.mock("./useHideOnScroll", () => ({
    useHideOnScroll: () => true,
    useScrolled: () => true,
}));

const render = () => {
    hooks.position = 0;
    return SiteHeader();
};

beforeEach(() => {
    hooks.state = [];
    community.discordOnline = null;
    community.repoStars = null;
});

const renderMarkup = () => {
    hooks.position = 0;
    return renderToStaticMarkup(<SiteHeader />);
};

describe("site navigation accessibility", () => {
    it("reveals a scroll-hidden header while focus stays inside it", () => {
        expect(render().props.className).toContain("-translate-y-full");
        expect(render().props.onFocusCapture).toBeTypeOf("function");
        render().props.onFocusCapture();
        expect(render().props.className).not.toContain("-translate-y-full");

        render().props.onBlurCapture({
            currentTarget: { contains: () => true },
            relatedTarget: {},
        });
        expect(render().props.className).not.toContain("-translate-y-full");

        render().props.onBlurCapture({
            currentTarget: { contains: () => false },
            relatedTarget: null,
        });
        expect(render().props.className).toContain("-translate-y-full");
    });

    it("puts the visible compact count first in the Discord and GitHub badge names", () => {
        community.discordOnline = 1137;
        community.repoStars = 5395;
        const markup = renderMarkup();

        expect(markup).toContain('aria-label="Star us on GitHub: 5.3K stars"');
        expect(markup).toContain('title="Star us on GitHub (5,395 stars)"');
        expect(markup).toMatch(/<span>5\.3K<\/span>/);

        expect(markup).toContain(
            'aria-label="Join the Discord: 1.1K online now"',
        );
        expect(markup).toContain(
            'title="Join the Discord (1,137 users online now)"',
        );
        expect(markup).toMatch(/1\.1K online/);
    });
});

describe("header social label builders", () => {
    it("includes the compact count that the badge shows", () => {
        expect(githubStarsLabel(5395)).toBe("Star us on GitHub: 5.3K stars");
        expect(githubStarsLabel(5395)).toContain(formatCount(5395));
        expect(discordOnlineLabel(1137)).toBe(
            "Join the Discord: 1.1K online now",
        );
        expect(discordOnlineLabel(1137)).toContain(
            `${formatCount(1137)} online`,
        );
        expect(discordDrawerLabel(1137)).toBe("Discord: 1.1K online now");
        expect(discordDrawerLabel(1137)).toContain("1.1K online");
    });

    it("leaves short counts unchanged", () => {
        expect(githubStarsLabel(850)).toBe("Star us on GitHub: 850 stars");
        expect(discordOnlineLabel(999)).toBe(
            "Join the Discord: 999 online now",
        );
        expect(discordOnlineLabel(999)).toContain("999 online");
        expect(discordDrawerLabel(999)).toBe("Discord: 999 online now");
    });

    it("falls back to the visible label name when no count is known", () => {
        expect(discordDrawerLabel(null)).toBe("Discord");
    });
});
