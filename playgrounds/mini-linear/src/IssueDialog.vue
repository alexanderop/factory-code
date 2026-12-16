<script setup lang="ts">
import { onMounted, ref } from "vue";
import { X, Send, Trash2 } from "@lucide/vue";
import { labels, members, priorities, stages, type Issue } from "./board";
import { board, save } from "./store";
const props = defineProps<{ issue: Issue }>();
const emit = defineEmits<{ close: [] }>();
const draft = ref({ ...props.issue, comments: [...props.issue.comments] });
const dialog = ref<HTMLDialogElement>();
const comment = ref("");
const error = ref("");
const saving = ref(false);
onMounted(() => dialog.value?.showModal());
async function submit(remove = false) {
  if (saving.value || (remove && !confirm("Delete this issue?"))) return;
  saving.value = true;
  try {
    if (remove) await board.delete(draft.value.id);
    else
      await save({
        ...draft.value,
        comments: [
          ...draft.value.comments,
          ...(comment.value.trim() ? [comment.value.trim()] : []),
        ],
      });
    dialog.value?.close();
  } catch (e) {
    error.value = String(e);
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <dialog ref="dialog" aria-labelledby="editor-title" @close="emit('close')">
    <form class="space-y-5" @submit.prevent="submit()">
      <header class="between">
        <strong id="editor-title">{{ draft.id ? "ORB-" + draft.id : "New issue" }}</strong
        ><button type="button" class="icon" aria-label="Close" @click="dialog?.close()">
          <X />
        </button>
      </header>
      <input
        v-model="draft.title"
        aria-label="Issue title"
        class="field title"
        placeholder="Issue title"
        required
        maxlength="160"
        autofocus
      />
      <textarea
        v-model="draft.description"
        class="field"
        rows="3"
        aria-label="Description"
        placeholder="Add a description…"
      />
      <div class="grid grid-cols-2 gap-3">
        <label
          >Status<select v-model="draft.stage" class="field">
            <option v-for="s in stages" :key="s">{{ s }}</option>
          </select></label
        >
        <label
          >Priority<select v-model="draft.priority" class="field">
            <option v-for="p in priorities" :key="p">{{ p }}</option>
          </select></label
        >
        <label
          >Label<select v-model="draft.label" class="field">
            <option v-for="l in labels" :key="l">{{ l }}</option>
          </select></label
        >
        <label
          >Assignee<select v-model="draft.assignee" class="field">
            <option v-for="m in members" :key="m">{{ m }}</option>
          </select></label
        >
        <label
          >Points<input
            v-model.number="draft.points"
            class="field"
            type="number"
            min="0"
            max="99"
            required
        /></label>
      </div>
      <section v-if="draft.id" class="space-y-2">
        <strong>Comments</strong>
        <p v-for="(c, i) in draft.comments" :key="i" class="note">{{ c }}</p>
        <input
          v-model="comment"
          aria-label="Add comment"
          placeholder="Add a comment and save…"
          class="field"
        />
      </section>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer class="between">
        <button v-if="draft.id" type="button" class="danger" @click="submit(true)">
          <Trash2 /> Delete
        </button>
        <button class="primary ml-auto" :disabled="saving">
          <Send />{{ draft.id ? "Save changes" : "Create issue" }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
