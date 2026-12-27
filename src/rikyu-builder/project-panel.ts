// The project list beside the desk (src/rikyu-builder/SPECIFICATION.md): every
// project the app keeps, the shown one marked, to open, make, rename, copy
// and delete them. It only draws the list and says what was asked; the app
// (app.ts) keeps the projects.

import type { ProjectSummary } from './book-store';

export interface ProjectPanelActions {
    readonly open: (key: string) => void;
    readonly create: () => void;
    /** Renames a project; why the name cannot be used, or null. */
    readonly rename: (key: string, name: string) => string | null;
    readonly duplicate: (key: string) => void;
    readonly remove: (key: string) => void;
}

export interface ProjectPanel {
    readonly element: HTMLElement;
    readonly render: (projects: readonly ProjectSummary[], shown: string | null) => void;
    /** Shows what keeps the projects from being read or saved above the list, or (null) takes it away. */
    readonly notice: (text: string | null) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
    add: 'M12 5v14M5 12h14',
    rename: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
    duplicate: 'M9 9h11v11H9zM5 15H4V4h11v1',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    // A chevron pointing the way the list goes: left (or up, on a phone) to fold it away.
    fold: 'M15 6l-6 6 6 6'
} as const;

/** Where the browser remembers that the list is folded away, as a setting of this screen, not of any workbook. */
const FOLDED_KEY = 'rikyu-builder.projects-folded';
const readFolded = (): boolean => {
    try {
        return localStorage.getItem(FOLDED_KEY) === '1';
    } catch {
        return false;
    }
};
const keepFolded = (folded: boolean): void => {
    try {
        if (folded) localStorage.setItem(FOLDED_KEY, '1');
        else localStorage.removeItem(FOLDED_KEY);
    } catch {
        // A browser that keeps nothing folds the list for this visit only.
    }
};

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

export const createProjectPanel = (actions: ProjectPanelActions): ProjectPanel => {
    const element = document.createElement('aside');
    element.className = 'project-panel';
    element.setAttribute('aria-label', 'Projects');
    const head = document.createElement('div');
    head.className = 'project-panel-head';
    const title = document.createElement('h2');
    title.className = 'project-panel-title';
    title.textContent = 'Projects';
    const add = iconButton('New project', ICONS.add, 'is-new');
    add.addEventListener('click', () => actions.create());
    // Folds the list away, leaving only this button (a narrow strip beside the desk, or on a phone the heading under it), and unfolds it.
    const fold = iconButton('Fold the project list', ICONS.fold, 'is-fold');
    const setFolded = (folded: boolean): void => {
        element.classList.toggle('is-folded', folded);
        const label = folded ? 'Show the project list' : 'Fold the project list';
        fold.title = label;
        fold.setAttribute('aria-label', label);
        fold.setAttribute('aria-expanded', String(!folded));
    };
    fold.addEventListener('click', () => {
        const folded = !element.classList.contains('is-folded');
        setFolded(folded);
        keepFolded(folded);
    });
    head.append(fold, title, add);
    const list = document.createElement('ul');
    list.className = 'project-list';
    // What keeps the projects from being read or saved, said where they are listed: the editor's error area is not in sight on the Sheet.
    const note = document.createElement('p');
    note.className = 'project-notice';
    note.setAttribute('role', 'status');
    note.hidden = true;
    element.append(head, note, list);
    list.id = `project-list-${Math.random().toString(36).slice(2)}`;
    fold.setAttribute('aria-controls', list.id);
    setFolded(readFolded());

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
        list.replaceChildren(...projects.map(row));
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
        }
    };
};
