/**
 * Every API endpoint, in one list. The OpenAPI document is built from it,
 * so an endpoint missing here is missing from the docs.
 */
import * as checkin from "./checkin.ts";
import * as contacts from "./contacts.ts";
import { getDashboard } from "./dashboard.ts";
import * as events from "./events.ts";
import * as extension from "./extension.ts";
import * as files from "./files.ts";
import * as guests from "./guests.ts";
import * as own from "./own-sources.ts";
import { packCheckPlan, packCheckReport } from "./pack-checks.ts";
import { getMe } from "./me.ts";
import * as pages from "./pages.ts";
import * as payments from "./payments.ts";
import { health } from "./system.ts";
import { syncOverview } from "./sync.ts";
import { getEventBrief, getEventInsights, getIvyAllowance, getWorkspaceInsights } from "./insights.ts";
import * as ivy from "./ivy.ts";
import { getCurrentWorkspace, listWorkspaces, updateCurrentWorkspace } from "./workspaces.ts";

export const endpoints = {
  health,
  getMe,
  listWorkspaces,
  getCurrentWorkspace,
  getDashboard,
  updateCurrentWorkspace,
  listEvents: events.listEvents,
  createEvent: events.createEvent,
  getEvent: events.getEvent,
  updateEvent: events.updateEvent,
  publishEvent: events.publishEvent,
  archiveEvent: events.archiveEvent,
  duplicateEvent: events.duplicateEvent,
  deleteEvent: events.deleteEvent,
  listGuests: guests.listGuests,
  addGuest: guests.addGuest,
  cancelGuest: guests.cancelGuest,
  restoreGuest: guests.restoreGuest,
  updateGuest: guests.updateGuest,
  importGuests: guests.importGuests,
  exportGuests: guests.exportGuests,
  contactsOverview: contacts.contactsOverview,
  listContacts: contacts.listContacts,
  getContact: contacts.getContact,
  createContact: contacts.createContact,
  updateContact: contacts.updateContact,
  tagContacts: contacts.tagContacts,
  importContacts: contacts.importContacts,
  exportContacts: contacts.exportContacts,
  checkinRoster: checkin.checkinRoster,
  recordScans: checkin.recordScans,
  walkIn: checkin.walkIn,
  undoCheckin: checkin.undoCheckin,
  checkinStats: checkin.checkinStats,
  uploadFile: files.uploadFile,
  getFile: files.getFile,
  setAvatar: files.setAvatar,
  removeAvatar: files.removeAvatar,
  setWorkspaceLogo: files.setWorkspaceLogo,
  removeWorkspaceLogo: files.removeWorkspaceLogo,
  listPages: pages.listPages,
  getPageSettings: pages.getPageSettings,
  updatePageSettings: pages.updatePageSettings,
  getOrganiserPage: pages.getOrganiserPage,
  getPublicPage: pages.getPublicPage,
  registerOnPage: pages.registerOnPage,
  recordPageView: pages.recordPageView,
  getPaymentSettings: payments.getPaymentSettings,
  connectPaystack: payments.connectPaystack,
  disconnectPaystack: payments.disconnectPaystack,
  eventPayments: payments.eventPayments,
  paystackWebhook: payments.paystackWebhook,
  connectBrowser: extension.connectBrowser,
  listBrowsers: extension.listBrowsers,
  disconnectBrowser: extension.disconnectBrowser,
  disconnectSelf: extension.disconnectSelf,
  extensionMe: extension.extensionMe,
  listSites: extension.listSites,
  getSite: extension.getSite,
  extensionEvents: extension.extensionEvents,
  listingSource: extension.listingSource,
  saveListing: extension.saveListing,
  eventListings: extension.eventListings,
  listingActivity: extension.listingActivity,
  syncOverview,
  packCheckPlan,
  packCheckReport,
  getEventInsights,
  getWorkspaceInsights,
  getEventBrief,
  getIvyAllowance,
  askIvy: ivy.askIvy,
  ivyAct: ivy.ivyAct,
  planEvent: ivy.planEvent,
  writeCopy: ivy.writeCopy,
  listNudges: ivy.listNudges,
  dismissNudge: ivy.dismissNudge,
  getDebrief: ivy.getDebrief,
  getDebriefWords: ivy.getDebriefWords,
  uploadRecording: extension.uploadRecording,
  saveAttendees: extension.saveAttendees,
  liveListings: extension.liveListings,
  platformAttendees: extension.platformAttendees,
  listOwnSources: own.listOwnSources,
  createInbox: own.createInbox,
  deleteOwnSource: own.deleteOwnSource,
  createOwnPage: own.createOwnPage,
  saveOwnPeople: own.saveOwnPeople,
  ownPages: own.ownPages,
  receiveInbox: own.receiveInbox,
};
