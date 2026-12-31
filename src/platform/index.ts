// The platform seam: what the GUI asks of the web page it runs in. The
// Playground is a web page only (the desktop app went to Rikyu Builder's own
// repository with Rikyu Builder, 2026-12-31), so this is the one host.

export interface Runtime {
    onReady(callback: () => void): void;
}

/**
 * Host-configurable execution water levels (LANG.MACHINE.LIMITS).
 * These are runtime safety controls, not language semantics: a host may
 * raise or lower them without changing what any program means, and
 * conformance never depends on a particular value.
 */
export interface ExecutionConfig {
    /**
     * Execution step budget for one run. Positive integer; `undefined`
     * keeps the interpreter's own default (`DEFAULT_MAX_EXECUTION_STEPS`,
     * derived from the host time budget — see that constant's doc comment
     * for the derivation; the value is not restated on this side).
     */
    readonly stepLimit?: number;
}

export interface PlatformAdapter {
    readonly runtime: Runtime;
    /**
     * Where the host surfaces execution settings (LANG.MACHINE.LIMITS water
     * levels). Empty = all interpreter defaults; a web host embedding the
     * playground fills in e.g. stepLimit here.
     */
    readonly executionConfig: ExecutionConfig;
}

const PLATFORM: PlatformAdapter = {
    executionConfig: {},
    runtime: {
        onReady(callback: () => void): void {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', callback, { once: true });
                return;
            }
            callback();
        }
    }
};

export function getPlatform(): PlatformAdapter {
    return PLATFORM;
}
