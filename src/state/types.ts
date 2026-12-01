import type { Phase } from "../data/phases";
import type { StyleId, Tier } from "../lib/prompt";
import type { PlanStatus } from "../lib/status";

export type ZoneKind = "inside" | "outside";

export type Property = {
  id: string;
  name: string;
  suburb: string;
  ownerId: string;
  coverPhotoId: string;
  placeId?: string;
  externalPlaceId?: string;
  placeName?: string;
};

export type ZoneAnswer = {
  questionId: string;
  text: string;
};

export type Zone = {
  id: string;
  propertyId: string;
  key: string;
  name: string;
  /** Missing when the owner named a zone and did not pick inside or outside. */
  kind?: ZoneKind;
  sizeM2?: number;
  order: number;
  hidden: boolean;
  answers: ZoneAnswer[];
};

export type Photo = {
  id: string;
  zoneId: string;
  url: string;
  width: number;
  height: number;
  starred: boolean;
  sourceName?: string;
};

export type ReactionKind = "like" | "dislike";

/** One person's reaction on an after. Uploaded and generated afters use the same list. */
export type AfterReaction = {
  personId: string;
  /** Shown for someone else. The person viewing is displayed as "you". */
  name: string;
  kind: ReactionKind;
};

export type Proposal = {
  id: string;
  planId: string;
  zoneId: string;
  beforePhotoId: string;
  imageUrl: string;
  createdAt: string;
  /** Missing means a generated picture, so older plans keep their cap. */
  source?: "generated" | "uploaded";
  width?: number;
  height?: number;
  reactions?: AfterReaction[];
  /** Set when Generate. used a before that is too small to come out sharp. */
  softBefore?: boolean;
};

export type PlanLink = {
  planId: string;
  zoneId: string;
  style?: StyleId;
  styleNote?: string;
  /** Short reading of an uploaded after. Stays when this zone picks another chip. */
  readLine?: string;
  /** Set on zones that follow another zone's uploaded look. */
  styleFromZoneId?: string;
  /** Uploaded picture used as the style reference. */
  styleReferenceProposalId?: string;
  /** Use this style on the other zones. Starts on after an upload. */
  shareLook?: boolean;
  budget?: Tier;
  keep: string[];
  replace: string[];
  proposalIds: string[];
  approvedProposalId?: string;
  skipped: boolean;
  attempts: number;
  questionsPending: boolean;
  lastFailed: boolean;
};

export type Plan = {
  id: string;
  propertyId: string;
  name: string;
  status: PlanStatus;
  createdAt: string;
  phasesApproved: boolean;
  projectId?: string;
  projectUrl?: string;
  /** Last zone the owner opened on this plan. */
  lastZoneId?: string;
  /** Work list for Project (Prep, Plumbing and electrics). Not spend phases. */
  phases: Phase[];
  /** Whole rands the owner can spend on this plan. Not the estimate and not a quote. */
  availableToSpend?: number;
  /** This plan's spend sequence. A zone sits in at most one of these. */
  spendPhases?: SpendPhase[];
  /** Picture-chat decisions for this plan. Older documents omit the list. */
  decisions?: Decision[];
};

export type DecisionColumn = "backlog" | "approved" | "rejected" | "archived";

export type Decision = {
  id: string;
  zoneId: string;
  pictureId: string;
  line: string;
  column: DecisionColumn;
  /** True until the owner moves the card. */
  suggested: boolean;
  /** The owner rewrote the line, so a later message does not replace it. */
  edited?: boolean;
  createdAt: string;
  messageIds: string[];
};

export type SpendPhase = {
  id: string;
  name: string;
  order: number;
  zoneIds: string[];
};

export type CalloutRequest = {
  id: string;
  planId: string;
  zoneId: string;
  scope: string;
  beforeUrl: string;
  afterUrl: string;
  createdAt: string;
};

/** One line in a zone thread. Chips are the answers offered on a question. */
export type ThreadMessage = {
  id: string;
  zoneId: string;
  authorId: string;
  text: string;
  createdAt: string;
  chips?: string[];
  questionId?: string;
  /** Set when the message is about one before or after. Older messages omit it. */
  pictureId?: string;
};

/** One room read from the property's floor plan. Sizes are square metres. */
export type FloorRoom = {
  id: string;
  /** Name as written on the plan. */
  name: string;
  sizeM2: number;
  /** Metres from the south-west corner of the ground floor. */
  x: number;
  y: number;
  w: number;
  d: number;
  /** Matched zone. Missing when the room is unmatched. */
  zoneId?: string;
  /** Left out of the walk. The shell of the room stays. */
  skipped: boolean;
  /** Zone size at match time, kept so the owner can switch back. */
  typedM2?: number;
  /** Present when the plan size and the typed size disagree. Typed is the default. */
  sizeChoice?: "typed" | "plan";
};

/** The one floor plan on a property. Every plan on that property uses this walk. */
export type FloorPlan = {
  id: string;
  propertyId: string;
  photoUrl: string;
  photoWidth: number;
  photoHeight: number;
  /** The photo looked like more than one floor. The walk uses the ground floor. */
  multiFloor: boolean;
  rooms: FloorRoom[];
};

export type State = {
  version: 2;
  sample: boolean;
  properties: Property[];
  zones: Zone[];
  photos: Photo[];
  plans: Plan[];
  links: PlanLink[];
  proposals: Proposal[];
  requests: CalloutRequest[];
  /** Zone threads. The owner posts for now; authorId is ready for other people. */
  messages: ThreadMessage[];
  /** One plan photo per property. Older documents omit the list. */
  floorPlans?: FloorPlan[];
  activePropertyId: string;
  activePlanId: string | null;
};

export function withMessages(state: State): State {
  const messages = Array.isArray(state.messages) ? state.messages : [];
  const floorPlans = Array.isArray(state.floorPlans) ? state.floorPlans : [];
  if (messages === state.messages && floorPlans === state.floorPlans) return state;
  return { ...state, messages, floorPlans };
}

export function emptyLink(planId: string, zoneId: string): PlanLink {
  return {
    planId,
    zoneId,
    keep: [],
    replace: [],
    proposalIds: [],
    skipped: false,
    attempts: 0,
    questionsPending: false,
    lastFailed: false,
  };
}
