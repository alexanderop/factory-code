<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { liveQuery } from "dexie";
import {
  Layers,
  Columns3,
  CircleUserRound,
  Sun,
  Moon,
  FlaskConical,
  RotateCcw,
  Plus,
  Search,
  Check,
  Copy,
  X,
  SlidersHorizontal,
  MessageSquare,
  CircleCheck,
  CircleDashed,
  Circle,
  CircleDot,
  Hexagon,
  ArrowUpRight,
  ChevronRight,
  PanelLeft,
  TriangleAlert,
} from "@lucide/vue";
import {
  stages,
  labels,
  priorities,
  members,
  initials,
  byPriority,
  matches,
  estimate,
  newIssue,
  type Stage,
  type Issue,
} from "./board";
import { board, reset } from "./store";
import { scenarios } from "./scenarios";
import IssueDialog from "./IssueDialog.vue";

const dark = ref(localStorage.getItem("orbit-theme") === "dark");
const sidebar = ref(false);
const issues = ref<Issue[]>([]);
const mine = ref(false);
const query = ref("");
const label = ref("");
const priority = ref("");
const editing = ref<Issue>();
const dragging = ref<number>();
const over = ref<Stage>();
const error = ref("");
const copied = ref("");
const lab = ref<HTMLDialogElement>();
const search = ref<HTMLInputElement>();
const icons = [CircleDashed, Circle, CircleDot, CircleCheck];
const filtered = computed(() =>
  issues.value
    .filter(
      (i) =>
        (!mine.value || i.assignee === members[0]) &&
        (!label.value || i.label === label.value) &&
        (!priority.value || i.priority === priority.value) &&
        matches(i, query.value),
    )
    .sort(byPriority),
);
const columns = computed(() =>
  stages.map((name, index) => ({
    name,
    icon: icons[index],
    cards: filtered.value.filter((i) => i.stage === name),
  })),
);
const done = computed(() => issues.value.filter((i) => i.stage === "Done").length);
const listening = liveQuery(() => board.toArray()).subscribe({
  next: (rows) => (issues.value = rows),
  error: (e) => (error.value = String(e)),
});
function shortcuts(e: KeyboardEvent) {
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    editing.value ||
    lab.value?.open ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLSelectElement
  )
    return;
  if (e.key === "/") {
    e.preventDefault();
    search.value?.focus();
  }
  if (e.key === "c") editing.value = newIssue("Backlog");
}
onMounted(() => document.addEventListener("keydown", shortcuts));
onUnmounted(() => {
  listening.unsubscribe();
  document.removeEventListener("keydown", shortcuts);
});
function theme() {
  dark.value = !dark.value;
  localStorage.setItem("orbit-theme", dark.value ? "dark" : "light");
}
function clear() {
  query.value = "";
  priority.value = "";
  label.value = "";
  mine.value = false;
}
async function restore() {
  if (!confirm("Replace all board data with the original 12 issues?")) return;
  try {
    await reset();
    clear();
    sidebar.value = false;
  } catch (e) {
    error.value = String(e);
  }
}
function startDrag(e: DragEvent, id: number) {
  dragging.value = id;
  e.dataTransfer?.setData("text/plain", String(id));
}
function endDrag() {
  dragging.value = undefined;
  over.value = undefined;
}
async function drop(stage: Stage) {
  const id = dragging.value;
  endDrag();
  if (id)
    try {
      await board.update(id, { stage });
    } catch (e) {
      error.value = String(e);
    }
}
async function copy(name: string, prompt: string) {
  try {
    await navigator.clipboard.writeText(prompt);
    copied.value = name;
  } catch {
    copied.value = "";
  }
}
</script>
<template>
  <div class="shell" :class="{ dark }">
    <aside :class="{ shown: sidebar }">
      <div class="brand">
        <span class="logo"><Layers /></span>Mini Linear<button
          class="icon mobile ml-auto"
          aria-label="Close navigation"
          @click="sidebar = false"
        >
          <X />
        </button>
      </div>
      <nav>
        <small>Orbit Studio</small>
        <button
          :aria-pressed="!mine"
          @click="
            clear();
            sidebar = false;
          "
        >
          <Columns3 /> Launch board <span>{{ issues.length }}</span>
        </button>
        <button
          :aria-pressed="mine"
          @click="
            mine = true;
            sidebar = false;
          "
        >
          <CircleUserRound /> My issues
          <span>{{ issues.filter((i) => i.assignee === members[0]).length }}</span>
        </button>
        <small>Labels</small>
        <button
          v-for="name in labels"
          :key="name"
          :aria-pressed="label === name"
          @click="
            label = label === name ? '' : name;
            sidebar = false;
          "
        >
          <i :data-label="name" />{{ name
          }}<span>{{ issues.filter((i) => i.label === name).length }}</span>
        </button>
      </nav>
      <div class="mt-auto">
        <button class="lab" @click="lab?.showModal()">
          <FlaskConical />Test scenarios <ArrowUpRight class="ml-auto" />
        </button>
        <button @click="restore"><RotateCcw /> Reset board</button>
        <div class="profile">
          <b class="person" data-owner="0">AC</b>
          <div>
            Alex Chen
            <p>Orbit Studio</p>
          </div>
          <button class="icon ml-auto" aria-label="Toggle dark mode" @click="theme">
            <Sun v-if="dark" /><Moon v-else />
          </button>
        </div>
      </div>
    </aside>
    <main>
      <header class="top between">
        <div class="flex items-center gap-2">
          <button class="icon mobile" aria-label="Show navigation" @click="sidebar = true">
            <PanelLeft /></button
          ><Hexagon class="accent" />Orbit Studio <ChevronRight class="muted" />
          <strong>Projects</strong>
        </div>
        <div class="people">
          <b
            v-for="(person, i) in members"
            :key="person"
            class="person"
            :data-owner="i"
            :title="person"
            >{{ initials(person) }}</b
          >
        </div>
      </header>
      <div class="content">
        <div class="between">
          <div>
            <h1>{{ mine ? "My issues" : "Launch board" }}</h1>
            <p class="muted">
              {{ filtered.length }}
              {{ filtered.length === 1 ? "issue" : "issues" }} ·
              {{ estimate(filtered) }}
              {{ estimate(filtered) === 1 ? "point" : "points" }}
            </p>
          </div>
          <button class="primary" @click="editing = newIssue('Backlog')">
            <Plus />New issue <kbd>C</kbd>
          </button>
        </div>
        <div class="toolbar">
          <label class="find"
            ><Search /><input
              ref="search"
              v-model="query"
              type="search"
              placeholder="Search issues…"
              aria-label="Search issues"
            /><kbd>/</kbd></label
          >
          <label class="filter"
            ><SlidersHorizontal /><select v-model="priority" aria-label="Filter by priority">
              <option value="">All priorities</option>
              <option v-for="p in priorities" :key="p">{{ p }}</option>
            </select></label
          >
          <button v-if="label || query || priority || mine" @click="clear"><X />Clear</button>
          <div class="progress">
            <progress :value="done" :max="issues.length || 1" />{{ done }} of
            {{ issues.length }} done
          </div>
        </div>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="lanes">
          <section
            v-for="column in columns"
            :key="column.name"
            class="lane"
            :class="{ over: over === column.name }"
            :aria-label="column.name"
            @dragover.prevent="over = column.name"
            @drop.prevent="drop(column.name)"
          >
            <header>
              <component :is="column.icon" :data-stage="column.name" /><strong>{{
                column.name
              }}</strong
              ><span>{{ column.cards.length }}</span
              ><button
                class="icon ml-auto"
                :aria-label="'Add to ' + column.name"
                @click="editing = newIssue(column.name)"
              >
                <Plus />
              </button>
            </header>
            <button
              v-for="issue in column.cards"
              :key="issue.id"
              class="card"
              draggable="true"
              @dragstart="startDrag($event, issue.id)"
              @dragend="endDrag"
              @click="editing = issue"
            >
              <span class="between"
                ><span class="code">ORB-{{ issue.id }}</span
                ><span
                  :class="['priority', issue.priority]"
                  :title="issue.priority"
                  :aria-label="issue.priority"
                  ><TriangleAlert v-if="issue.priority === 'Urgent'" /><template v-else
                    ><i /><i /><i /></template></span
              ></span>
              <strong>{{ issue.title }}</strong>
              <span class="tag" :data-label="issue.label"><i />{{ issue.label }}</span>
              <span class="foot">
                <b
                  class="person"
                  :data-owner="members.indexOf(issue.assignee)"
                  :title="issue.assignee"
                  :aria-label="issue.assignee"
                  >{{ initials(issue.assignee) }}</b
                >
                <span v-if="issue.comments.length" class="flex items-center gap-1"
                  ><MessageSquare />{{ issue.comments.length }}</span
                >
                <span class="points" :aria-label="issue.points + ' points'">{{
                  issue.points
                }}</span>
              </span>
            </button>
            <button class="add" @click="editing = newIssue(column.name)"><Plus />Add issue</button>
          </section>
        </div>
      </div>
    </main>
    <IssueDialog v-if="editing" :issue="editing" @close="editing = undefined" />
    <dialog ref="lab" aria-label="Factory test scenarios">
      <header class="between">
        <h2>Factory test scenarios</h2>
        <button class="icon" aria-label="Close scenarios" @click="lab?.close()">
          <X />
        </button>
      </header>
      <p class="muted my-3">
        Copy a request into the Mini Linear project in the scripted Factory session. Use
        mini-linear-bug for Bug fix and mini-linear for everything else. A regular session uses real
        agents.
      </p>
      <div v-for="[name, prompt] in scenarios" :key="name" class="scenario">
        <div class="between">
          <strong>{{ name }}</strong
          ><button :aria-label="'Copy ' + name" @click="copy(name, prompt)">
            <template v-if="copied === name"><Check />Copied</template
            ><template v-else><Copy />Copy</template>
          </button>
        </div>
        <p>{{ prompt }}</p>
      </div>
    </dialog>
  </div>
</template>
