import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(_input: unknown) {
  if (!isObject(_input)) throw httpError(400, 'Activity input is required');

  const { userId, teamId, type, minutes } = _input;
  if (
    typeof userId !== 'string'
    || typeof teamId !== 'string'
    || typeof type !== 'string'
    || typeof minutes !== 'number'
  ) {
    throw httpError(400, 'userId, teamId, type, and minutes are required');
  }

  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(teamId)) {
    throw httpError(400, 'Activity references must be valid IDs');
  }

  const [user, team] = await Promise.all([
    User.findById(userId),
    Team.findById(teamId),
  ]);
  if (!user || !team) throw httpError(404, 'Activity user or team was not found');
  if (!type.trim() || !Number.isFinite(minutes) || minutes < 1) {
    throw httpError(400, 'Activity type and minutes must be valid');
  }

  return Activity.create({
    user: user._id,
    team: team._id,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(_input: unknown) {
  if (!isObject(_input)) throw httpError(400, 'Team input is required');

  const name = typeof _input.name === 'string' ? _input.name.trim() : '';
  const mascot = typeof _input.mascot === 'string' ? _input.mascot.trim() : '';
  if (!name) throw httpError(400, 'Team name is required');
  if (!mascot) throw httpError(400, 'Team mascot is required');

  const memberInput = _input.members === undefined ? [] : _input.members;
  if (!Array.isArray(memberInput)) throw httpError(400, 'Team members must be an array');

  const memberIds: string[] = [];
  for (const member of memberInput) {
    if (typeof member !== 'string' || !mongoose.isValidObjectId(member)) {
      throw httpError(400, 'Team members must contain valid IDs');
    }
    memberIds.push(member);
  }
  if (memberIds.length > 0) {
    const memberCount = await User.countDocuments({ _id: { $in: memberIds } });
    if (memberCount !== memberIds.length) throw httpError(404, 'A team member was not found');
  }

  return Team.create({
    name,
    mascot,
    members: memberIds,
  });
}

export async function getLeaderboard() {
  const teams = await Team.find().lean();
  const activities = await Activity.find().lean();
  const totals = new Map<string, number>();

  for (const activity of activities) {
    const teamId = activity.team.toString();
    totals.set(teamId, (totals.get(teamId) ?? 0) + activity.points);
  }

  return teams
    .map((team) => ({
      teamName: team.name,
      totalPoints: totals.get(team._id.toString()) ?? 0,
    }))
    .sort((left, right) => right.totalPoints - left.totalPoints || left.teamName.localeCompare(right.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(_userEmail: string) {
  const email = decodeURIComponent(_userEmail).trim().toLowerCase();
  const user = await User.findOne({ email }).lean();
  if (!user) throw httpError(404, 'User was not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const goal = user.fitnessGoal?.toLowerCase();
  const activityType = recentActivity?.type?.toLowerCase();
  const focus = goal || activityType;

  const workouts = await Workout.find().lean();
  const matching = workouts.find((workout) =>
    focus && workout.focus.toLowerCase() === focus
  );
  const fallback = workouts.find((workout) =>
    activityType && workout.focus.toLowerCase() === activityType
  );
  const suggestion = matching ?? fallback ?? workouts[0];
  if (!suggestion) return [];

  const evidence = activityType
    ? `Based on your recent ${activityType} activity`
    : `Based on your ${goal ?? 'current'} fitness goal`;
  return [{
    ...suggestion,
    reason: `${evidence}; this workout supports ${suggestion.focus}.`,
  }];
}

export { User };
