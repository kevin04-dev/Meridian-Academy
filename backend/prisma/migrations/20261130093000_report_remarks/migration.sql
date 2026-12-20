-- CreateTable
CREATE TABLE "ReportRemark" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "examinationId" TEXT NOT NULL,
    "classTeacher" TEXT,
    "principal" TEXT,
    "conduct" TEXT,
    "attendanceNote" TEXT,
    "teacherNoteId" TEXT,
    "teacherNoteAt" TIMESTAMP(3),
    "principalNoteId" TEXT,
    "principalNoteAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportRemark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReportRemark_examinationId_idx" ON "ReportRemark"("examinationId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportRemark_studentId_examinationId_key" ON "ReportRemark"("studentId", "examinationId");

-- AddForeignKey
ALTER TABLE "ReportRemark" ADD CONSTRAINT "ReportRemark_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportRemark" ADD CONSTRAINT "ReportRemark_examinationId_fkey" FOREIGN KEY ("examinationId") REFERENCES "Examination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
