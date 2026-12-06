function getCourseCertificateSettings(course) {
  return {
    diplomaTemplate: String(course.diplomaTemplate || "Aprovechamiento").trim() || "Aprovechamiento",
    certificateCity: String(course.certificateCity || "").trim(),
    certificateContents: Array.isArray(course.certificateContents) ? course.certificateContents : [],
    certificateRevision: Number(course.certificateRevision || 0)
  };
}

function parseCertificateSections(lines) {
  const manualLines = Array.isArray(lines) ? lines.map((item) => String(item || "").trim()).filter(Boolean) : [];
  if (!manualLines.length) {
    return [];
  }

  const sections = [];
  const looseItems = [];

  manualLines.forEach((line) => {
    const [rawTitle, rawItems] = line.split("|");
    if (rawItems !== undefined) {
      const title = rawTitle.trim();
      const items = rawItems
        .split(";")
        .map((item) => item.trim())
        .filter(Boolean);
      if (title && items.length) {
        sections.push({ title, items });
        return;
      }
    }

    looseItems.push(line);
  });

  if (looseItems.length) {
    sections.unshift({
      title: "Contenidos principales",
      items: looseItems
    });
  }

  return sections;
}

function getCourseCertificateSections(course) {
  const manualSections = parseCertificateSections(course.certificateContents);
  if (manualSections.length) {
    return manualSections;
  }

  const moduleSections = (course.modules || [])
    .map((module) => {
      const items = [];
      if (module.goal) {
        items.push(module.goal);
      }
      (module.lessons || []).forEach((lesson) => {
        if (lesson.title) {
          items.push(lesson.title);
        }
        if (lesson.takeaway) {
          items.push(lesson.takeaway);
        }
      });
      if (module.deliverable) {
        items.push(module.deliverable);
      }

      return {
        title: module.title || "Bloque formativo",
        items: Array.from(new Set(items.map((item) => String(item || "").trim()).filter(Boolean)))
      };
    })
    .filter((section) => section.items.length);

  if (moduleSections.length) {
    return moduleSections;
  }

  const objectiveSections = (course.objectives || []).length
    ? [
        {
          title: "Contenidos principales",
          items: [...new Set((course.objectives || []).map((item) => String(item || "").trim()).filter(Boolean))]
        }
      ]
    : [];

  return objectiveSections;
}

module.exports = { getCourseCertificateSettings, getCourseCertificateSections };
