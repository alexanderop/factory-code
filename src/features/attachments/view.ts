import { readerFor } from "../viewer/readers.ts";
import { previewDocument } from "../viewer/view.ts";
import {
  sizeLabel,
  uploadUrl,
  previewBytes,
  type Attachment,
  type Attachments,
} from "../../../shared/uploads.ts";
import { Msg, selected, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { owner } from "./update.ts";

export function uploadAttributes(m: Model, enabled: boolean, queue = false) {
  const key = owner(m, queue);
  const files = queue ? m.queueAttachments : m.attachments;

  return {
    "data-upload-owner": enabled && !m.busy ? key : "",
    "data-count": String(
      files.length + m.uploads.filter((u) => u.owner === key).length,
    ),
  };
}

export function picker(h: H, m: Model, question = false) {
  return h.div.class("line attachment-controls").children(
    h.label
      .class("attach-picker icon-only")
      .attr("title", "Attach files")
      .children(
        Icon(h, "Paperclip"),
        h.input
          .attrs({
            type: "file",
            multiple: "",
            "aria-label": question ? "Attach answer files" : "Attach files",
          })
          .disabled(m.busy),
      ),
    !question &&
      m.runner === "local" &&
      !selected(m)?.remote &&
      m.desktop &&
      h.button
        .class("icon-only")
        .attrs({
          "aria-label": "Mention folder",
          title: "Mention folder",
          "data-pick-folder": "",
        })
        .disabled(m.busy)
        .children(Icon(h, "Folder")),
  );
}

function download(h: H, file: Attachment) {
  return h.a
    .class("icon-only")
    .attrs({
      href: uploadUrl(file.id) + "/download",
      download: file.name,
      title: "Download " + file.name,
      "aria-label": "Download " + file.name,
    })
    .children(Icon(h, "Download", 15));
}

export function shelf(
  h: H,
  files: Attachments,
  m?: Model,
  queue: boolean | string = false,
) {
  const pending = m?.uploads.filter((u) => u.owner === owner(m, queue)) ?? [];

  if (!files.length && !pending.length) return false;

  return h.div.class("attachment-shelf scroll").children(
    files.map((file) =>
      h.div
        .key(file.id)
        .class("attachment-chip")
        .children(
          h.button
            .class("attachment-open")
            .attrs({ title: file.name, "aria-label": "Preview " + file.name })
            .on("click", Msg.ViewAttachment({ file }))
            .children(
              file.type.startsWith("image/")
                ? h.img.attrs({
                    src: uploadUrl(file.id),
                    alt: "",
                    loading: "lazy",
                  })
                : Icon(h, "FileCode2", 19),
              h.span(
                h.strong.class("truncate").children(file.name),
                h.small(sizeLabel(file.size)),
              ),
            ),
          download(h, file),
          m &&
            Button(h, {
              label: "Remove " + file.name,
              variant: "icon",
              icon: "X",
              disabled: m.busy,
              onClick: Msg.Detach({ id: file.id, queue }),
            }),
        ),
    ),
    pending.map((u) =>
      h.div
        .key(u.token)
        .class("attachment-chip")
        .children(
          h.span
            .class("upload-status")
            .attr("role", "status")
            .children(
              h.strong.class("truncate").children(u.name),
              h.small("Uploading · " + u.percent + "%"),
            ),
          h.button
            .class("icon-only")
            .attrs({
              "aria-label": "Cancel upload " + u.name,
              "data-cancel-upload": u.token,
            })
            .children(Icon(h, "X")),
        ),
    ),
  );
}

export function attachmentDialog(h: H, m: Model) {
  const f = m.viewing;

  if (!f) return h.p("File unavailable.");
  const src = uploadUrl(f.id);

  const Reader = readerFor(f.name, f.type);

  return h.div.class("attachment-preview").children(
    h.div
      .class("apart")
      .children(h.strong(f.name), h.small(sizeLabel(f.size)), download(h, f)),
    f.type.startsWith("image/")
      ? h.img.attrs({ src, alt: f.name })
      : f.type.startsWith("video/")
        ? h.video.attrs({
            src,
            controls: "",
            preload: "metadata",
            "aria-label": f.name,
          })
        : f.type.startsWith("audio/")
          ? h.audio.attrs({
              src,
              controls: "",
              preload: "metadata",
              "aria-label": f.name,
            })
          : Reader
            ? h.div.class("attachment-document").children(
                Reader(h, {
                  key: f.id,
                  props: {
                    name: f.name,
                    source: { upload: f.id, size: f.size },
                  },
                }),
              )
            : f.type === "text/plain"
              ? h.div
                  .class("attachment-document")
                  .children(
                    f.size > previewBytes &&
                      h.p(
                        "Showing the first 256 KiB. Download for the full file.",
                      ),
                    m.fileContent === null
                      ? !m.error && h.p("Loading…")
                      : m.fileContent
                        ? previewDocument(
                            h,
                            m,
                            m.fileContent,
                            f.name,
                            "attachment-" + f.id,
                          )
                        : h.p("Empty file"),
                  )
              : h.p("Download this file to view it in a compatible app."),
  );
}
