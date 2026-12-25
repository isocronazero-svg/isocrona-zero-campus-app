"use strict";

const { randomUUID } = require("node:crypto");
const { campusAttachmentMaxBase64Bytes } = require("./http");

const pick = (source, fields) => Object.fromEntries(fields.filter(key => Object.hasOwn(source, key)).map(key => [key, structuredClone(source[key])]));
const each = (source, fn) => (Array.isArray(source) ? source : []).filter(item => item && typeof item === "object").map(fn);
const strings = source => (Array.isArray(source) ? source : []).filter(item => typeof item === "string");
const question = q => ({ ...pick(q, ["id", "prompt", "correctAnswer", "correctIndex", "explanation", "label", "sourceModuleId", "sourceLessonId"]), options: strings(q.options) });

function isPrivateCourseDuplicate(course) {
  return String(course?.id || "").startsWith("course-copy-") &&
    (!course.startDate || !course.endDate || course.status === "Planificacion");
}

function buildCourseDuplicate(source, id) {
  let available = campusAttachmentMaxBase64Bytes;
  const resources = each(source.resources, resource => {
    const expected = `/api/courses/${encodeURIComponent(source.id)}/teaching/resources/${encodeURIComponent(resource.id)}`;
    const content = resource.attachment?.contentBase64;
    if (resource.url !== expected || typeof content !== "string" || !content.length || content.length > available ||
        !["alumnado", "interno", "instructores"].includes(resource.visibility)) return null;
    available -= content.length;
    const resourceId = `resource-${randomUUID()}`;
    return {
      ...pick(resource, ["label", "type", "description", "visibility"]),
      id: resourceId,
      url: `/api/courses/${encodeURIComponent(id)}/teaching/resources/${encodeURIComponent(resourceId)}`,
      attachment: pick(resource.attachment, ["name", "type", "size", "contentBase64"])
    };
  }).filter(Boolean);
  return {
    ...pick(source, ["courseClass", "type", "summary", "hours", "capacity", "modality", "audience", "accessScope",
      "contentTemplate", "certificateCity", "diplomaTemplate", "enrollmentFee", "memberEnrollmentFee", "nonMemberEnrollmentFee", "feedbackEnabled",
      "feedbackRequiredForDiploma", "journeyTypeId", "journeyTypeLabel"]),
    id, title: `${source.title} (copia)`, status: "Planificacion", contentStatus: "draft",
    startDate: "", endDate: "", enrollmentOpensAt: "", enrollmentClosesAt: "",
    objectives: strings(source.objectives), materials: strings(source.materials),
    evaluationCriteria: strings(source.evaluationCriteria), certificateContents: strings(source.certificateContents),
    sessions: each(source.sessions, session => pick(session, ["title", "focus", "duration"])),
    modules: each(source.modules, module => ({
      ...pick(module, ["id", "title", "goal", "format", "deliverable"]),
      lessons: each(module.lessons, lesson => ({
        ...pick(lesson, ["id", "title", "type", "duration", "resource", "instructions", "body", "activity", "takeaway", "assetLabel", "publicationStatus"]),
        blocks: each(lesson.blocks, block => ({ ...pick(block, ["id", "type", "title", "content", "required", "finalTest"]), questions: each(block.questions, question) }))
      }))
    })),
    questionBank: each(source.questionBank, question), resources,
    enrolledIds: [], waitingIds: [], enrollmentSubmissions: [], feedbackResponses: [], feedbackReminderLog: {},
    attendance: {}, evaluations: {}, contentProgress: {}, diplomaReady: [], diplomaRegistry: {}, mailsSent: []
  };
}

module.exports = { buildCourseDuplicate, isPrivateCourseDuplicate };
