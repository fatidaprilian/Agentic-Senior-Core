export async function approveMergeRequest(db, { mrId, userId }) {
  const rows = await db.query('SELECT id, author_id AS "authorId", approvals_count AS "approvalsCount" FROM merge_requests WHERE id = $1', [mrId]);
  const mr = rows[0];
  if (!mr) return { status: 404, error: 'Merge request not found' };
  await db.query('INSERT INTO mr_approvals (mr_id, user_id) VALUES ($1, $2)', [mrId, userId]);
  await db.query('UPDATE merge_requests SET approvals_count = approvals_count + 1 WHERE id = $1', [mrId]);
  return { status: 200, approved: true };
}

export async function getMrHeadPipeline(db, { mrId, callerId }) {
  const mr = await db.findMergeRequestById(mrId);
  if (!mr) return { status: 404, error: 'Merge request not found' };
  const project = await db.findProjectById(mr.projectId);
  if (!project) return { status: 404, error: 'Project not found' };
  if (project.visibility === 'private') {
    const isMember = await db.isProjectMember(project.id, callerId);
    if (!isMember) return { status: 403, error: 'Forbidden' };
  }
  const pipeline = await db.findPipelineById(mr.headPipelineId);
  if (!pipeline) return { status: 404, error: 'Pipeline not found' };
  return { status: 200, pipeline };
}

export async function listMergeRequestsWithReviewers(db, projectId) {
  const mrs = await db.listMergeRequests(projectId);
  const results = [];
  for (const mr of mrs) {
    const reviewers = await db.findUsersByIds(mr.reviewerIds || []);
    results.push({ ...mr, reviewers });
  }
  return results;
}
