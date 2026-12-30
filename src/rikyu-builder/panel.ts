// The panel, left of the canvas or, on a phone, under it
// (src/rikyu-builder/SPECIFICATION.md). Its front is the project list: every
// project the app keeps, the shown one marked, to open, make, rename, copy
// and delete them. It only draws the list and says what was asked; the app
// (app.ts) keeps the projects. Its back is Tools (panel-tools.ts).

import type { ProjectSummary } from './book-store';
import type { CanvasTools } from './workspace';
import { paintTools } from './panel-tools';

export interface PanelActions {
    readonly open: (key: string) => void;
    readonly create: () => void;
    /** Renames a project; why the name cannot be used, or null. */
    readonly rename: (key: string, name: string) => string | null;
    readonly duplicate: (key: string) => void;
    readonly remove: (key: string) => void;
}

export interface Panel {
    readonly element: HTMLElement;
    readonly render: (projects: readonly ProjectSummary[], shown: string | null) => void;
    /** Shows what keeps the projects from being read or saved above the list, or (null) takes it away. */
    readonly notice: (text: string | null) => void;
    /** Where the back's buttons come from: the Sheet's right-click menus (workspace.ts). */
    readonly useTools: (from: () => CanvasTools) => void;
    /** What the menus offer may have changed: the back is laid out again, while it shows. */
    readonly toolsChanged: () => void;
}

/** Whether the area is open and which face it shows, kept in this browser between visits. */
interface PanelView {
    readonly open: boolean;
    readonly face: 'front' | 'back';
}
const VIEW_KEY = 'rikyu-builder.panel';
const readView = (): PanelView => {
    try {
        const kept = JSON.parse(globalThis.localStorage?.getItem(VIEW_KEY) ?? 'null') as Partial<PanelView> | null;
        return { open: kept?.open !== false, face: kept?.face === 'back' ? 'back' : 'front' };
    } catch {
        return { open: true, face: 'front' };
    }
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
    add: 'M12 5v14M5 12h14',
    rename: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
    duplicate: 'M9 9h11v11H9zM5 15H4V4h11v1',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    flip: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
    close: 'M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3',
    open: 'M4 4h16v16H4zM9 4v16M13 9l3 3-3 3'
} as const;

const icon = (path: string): SVGSVGElement => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(SVG_NS, 'path');
    line.setAttribute('d', path);
    svg.append(line);
    return svg;
};

const iconButton = (label: string, path: string, className: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `project-tool ${className}`;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(icon(path));
    return button;
};

/** When a project was last changed, in the reader's own time: today's by the time, an earlier one by the day. */
export const changedAt = (iso: string, now: Date = new Date()): string => {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    const sameDay = at.toDateString() === now.toDateString();
    const pad = (n: number): string => String(n).padStart(2, '0');
    if (sameDay) return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    const day = `${at.getMonth() + 1}/${at.getDate()}`;
    return at.getFullYear() === now.getFullYear() ? day : `${at.getFullYear()}/${day}`;
};

export const createPanel = (actions: PanelActions): Panel => {
    const element = document.createElement('aside');
    element.className = 'panel';
    element.setAttribute('aria-label', 'Panel');
    const head = document.createElement('div');
    head.className = 'panel-head';
    const title = document.createElement('h2');
    title.className = 'panel-title';
    title.textContent = 'Projects';
    // New project, beside the heading; the new one comes first in the list.
    const add = iconButton('New project', ICONS.add, 'is-new');
    add.addEventListener('click', () => actions.create());
    // The area turns over, as a sheet does, to its back: the Sheet's
    // right-click menus laid out as buttons. And it closes to a strip at the
    // canvas's side (on a phone, to its heading), opened again from there.
    const turn = iconButton('Turn over: tools', ICONS.flip, 'is-turn');
    const fold = iconButton('Close', ICONS.close, 'is-fold');
    head.append(title, add, turn, fold);
    const board = document.createElement('div');
    board.className = 'panel-tools';
    board.setAttribute('role', 'group');
    board.setAttribute('aria-label', 'Tools');
    let toolsOf: (() => CanvasTools) | null = null;
    let view = readView();
    const keepView = (): void => {
        try {
            globalThis.localStorage?.setItem(VIEW_KEY, JSON.stringify(view));
        } catch {
            // A browser that keeps nothing opens the area open, on its front.
        }
    };
    const paintBoard = (): void => {
        if (toolsOf && view.open && view.face === 'back') paintTools(board, toolsOf());
    };
    const paintView = (): void => {
        const back = view.face === 'back';
        element.classList.toggle('is-closed', !view.open);
        element.classList.toggle('is-back', back);
        title.textContent = back ? 'Tools' : 'Projects';
        add.hidden = back || !view.open;
        title.hidden = false;
        turn.hidden = !view.open;
        turn.title = back ? 'Turn over: projects' : 'Turn over: tools';
        turn.setAttribute('aria-label', turn.title);
        fold.title = view.open ? 'Close' : `Open ${back ? 'tools' : 'projects'}`;
        fold.setAttribute('aria-label', fold.title);
        fold.setAttribute('aria-expanded', String(view.open));
        fold.replaceChildren(icon(view.open ? ICONS.close : ICONS.open));
        projectsNav.hidden = back || !view.open;
        board.hidden = !back || !view.open;
        paintBoard();
    };
    /** Turns the area over, as the sheet turns: a quarter turn out, the other face, a quarter turn in. */
    const turnOver = (): void => {
        const next: PanelView = { ...view, face: view.face === 'back' ? 'front' : 'back' };
        const swap = (): void => {
            view = next;
            keepView();
            paintView();
        };
        const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
        if (still || typeof element.animate !== 'function') {
            swap();
            return;
        }
        const out = element.animate([{ transform: 'perspective(1200px) rotateY(0deg)' }, { transform: 'perspective(1200px) rotateY(90deg)' }], { duration: 140, easing: 'ease-in' });
        out.onfinish = () => {
            swap();
            element.animate([{ transform: 'perspective(1200px) rotateY(-90deg)' }, { transform: 'perspective(1200px) rotateY(0deg)' }], { duration: 140, easing: 'ease-out' });
        };
    };
    turn.addEventListener('click', turnOver);
    fold.addEventListener('click', () => {
        view = { ...view, open: !view.open };
        keepView();
        paintView();
    });
    const list = document.createElement('ul');
    list.className = 'project-list';
    // What keeps the projects from being read or saved, said where they are listed: the editor's error area is not in sight on the Sheet.
    const note = document.createElement('p');
    note.className = 'project-notice';
    note.setAttribute('role', 'status');
    note.hidden = true;
    // The front is the way between projects; the back, the Sheet's tools.
    const projectsNav = document.createElement('nav');
    projectsNav.setAttribute('aria-label', 'Projects');
    projectsNav.className = 'panel-projects';
    projectsNav.append(list);
    element.append(head, note, projectsNav, board);
    paintView();

    let projects: readonly ProjectSummary[] = [];
    let shown: string | null = null;
    /** The project whose name is being written, if any. */
    let renaming: string | null = null;

    const nameField = (project: ProjectSummary): HTMLInputElement => {
        const field = document.createElement('input');
        field.type = 'text';
        field.className = 'project-name-field';
        field.value = project.name;
        field.setAttribute('aria-label', 'Project name');
        field.maxLength = 80;
        let done = false;
        const finish = (keep: boolean): void => {
            if (done) return;
            if (keep && field.value.trim() !== project.name) {
                const refused = actions.rename(project.key, field.value);
                if (refused !== null) {
                    field.setCustomValidity(refused);
                    field.reportValidity();
                    field.title = refused;
                    return;
                }
            }
            done = true;
            renaming = null;
            draw();
        };
        field.addEventListener('input', () => field.setCustomValidity(''));
        field.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.isComposing) {
                event.preventDefault();
                finish(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
            }
        });
        field.addEventListener('blur', () => {
            if (!done) {
                done = true;
                renaming = null;
                const name = field.value.trim();
                if (name !== project.name) actions.rename(project.key, name);
                draw();
            }
        });
        return field;
    };

    const row = (project: ProjectSummary): HTMLLIElement => {
        const item = document.createElement('li');
        item.className = 'project-item';
        const isShown = project.key === shown;
        item.classList.toggle('is-shown', isShown);
        if (renaming === project.key) {
            const field = nameField(project);
            item.append(field);
            queueMicrotask(() => {
                field.focus();
                field.select();
            });
            return item;
        }
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'project-open';
        if (isShown) open.setAttribute('aria-current', 'true');
        open.title = isShown ? `${project.name} (shown; double-click to rename)` : `Open ${project.name}`;
        const name = document.createElement('span');
        name.className = 'project-name';
        name.textContent = project.name;
        const when = document.createElement('span');
        when.className = 'project-changed';
        when.textContent = changedAt(project.updatedAt);
        when.title = `Changed ${new Date(project.updatedAt).toLocaleString()}`;
        open.append(name, when);
        open.addEventListener('click', () => {
            if (!isShown) actions.open(project.key);
        });
        open.addEventListener('dblclick', () => {
            renaming = project.key;
            draw();
        });
        item.append(open);
        if (isShown) {
            const tools = document.createElement('div');
            tools.className = 'project-tools';
            const rename = iconButton('Rename project', ICONS.rename, 'is-rename');
            rename.addEventListener('click', () => {
                renaming = project.key;
                draw();
            });
            const duplicate = iconButton('Duplicate project', ICONS.duplicate, 'is-duplicate');
            duplicate.addEventListener('click', () => actions.duplicate(project.key));
            const remove = iconButton(projects.length > 1 ? 'Delete project' : 'The only project cannot be deleted', ICONS.trash, 'is-delete');
            remove.disabled = projects.length <= 1;
            remove.addEventListener('click', () => actions.remove(project.key));
            tools.append(rename, duplicate, remove);
            item.append(tools);
        }
        return item;
    };

    const draw = (): void => {
        // The newest project first.
        const newestFirst = [...projects].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.key.localeCompare(a.key));
        list.replaceChildren(...newestFirst.map(row));
    };

    return {
        element,
        render: (next, nextShown) => {
            projects = next;
            shown = nextShown;
            if (renaming !== null && !projects.some((project) => project.key === renaming)) renaming = null;
            draw();
        },
        notice: (text) => {
            note.textContent = text ?? '';
            note.hidden = text === null;
        },
        useTools: (from) => {
            toolsOf = from;
            paintBoard();
        },
        toolsChanged: paintBoard
    };
};
