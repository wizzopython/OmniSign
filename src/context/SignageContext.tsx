import React, { createContext, useContext, useState } from 'react';
import {
  DeviceScreen,
  MediaAsset,
  LayoutCanvas,
  Playlist,
  ScheduleEvent,
  DeploymentLog,
  UserAccount,
  AuditLogItem,
  NetworkAnalytics,
  UserRole,
  TargetType
} from '../types/signage';
import {
  INITIAL_SCREENS,
  INITIAL_ASSETS,
  INITIAL_LAYOUTS,
  INITIAL_PLAYLISTS,
  INITIAL_SCHEDULES,
  INITIAL_DEPLOYMENTS,
  INITIAL_USERS,
  INITIAL_AUDIT_LOGS,
  INITIAL_ANALYTICS
} from '../mock/initialData';
import { apiRequest } from '../utils/api';
import { matchesTarget } from '../utils/playback';
import { emptyWorkspace } from '../utils/workspace';
import { readLegacyWorkspace, useWorkspace, type CloudSession } from './useWorkspace';

const demoWorkspace = {
  screens: INITIAL_SCREENS, assets: INITIAL_ASSETS, layouts: INITIAL_LAYOUTS, playlists: INITIAL_PLAYLISTS,
  schedules: INITIAL_SCHEDULES, deployments: INITIAL_DEPLOYMENTS, auditLogs: INITIAL_AUDIT_LOGS,
};

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface SignageContextType {
  screens: DeviceScreen[];
  assets: MediaAsset[];
  layouts: LayoutCanvas[];
  playlists: Playlist[];
  schedules: ScheduleEvent[];
  deployments: DeploymentLog[];
  users: UserAccount[];
  auditLogs: AuditLogItem[];
  analytics: NetworkAnalytics;
  currentUser: UserAccount;
  activeTab: string;
  toasts: ToastMessage[];
  
  // Navigation & Selections
  setActiveTab: (tab: string) => void;
  selectedScreen: DeviceScreen | null;
  setSelectedScreen: (screen: DeviceScreen | null) => void;
  selectedLayout: LayoutCanvas | null;
  setSelectedLayout: (layout: LayoutCanvas | null) => void;
  loadScenarioPreset: (scenario: 'retail' | 'restaurant' | 'corporate' | 'emergency') => void;
  isCloud: boolean;
  saveStatus: 'saved' | 'saving' | 'retrying';
  hasLegacyWorkspace: boolean;
  importLegacyWorkspace: () => Promise<void>;
  requestPairCode: (screenId: string) => Promise<{ code: string; expiresIn: number }>;
  signOut: () => Promise<void>;
  setCurrentUserRole: (role: UserRole) => void;
  showToast: (title: string, message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  dismissToast: (id: string) => void;
  resetAllToDefaults: () => void;

  // Screen Actions
  addScreen: (screenData: Partial<DeviceScreen>) => DeviceScreen;
  updateScreen: (id: string, updates: Partial<DeviceScreen>) => void;
  deleteScreen: (id: string) => void;
  rebootScreen: (id: string) => void;
  syncScreen: (id: string) => void;
  triggerEmergencyBroadcast: (message: string, targetScreenIds?: string[]) => void;
  clearEmergencyBroadcast: (targetScreenIds?: string[]) => void;

  // Asset Actions
  addAsset: (asset: Omit<MediaAsset, 'id' | 'uploadedAt'>) => MediaAsset;
  deleteAsset: (id: string) => void;

  // Layout Actions
  addLayout: (layout: Omit<LayoutCanvas, 'id' | 'createdAt' | 'updatedAt'>) => LayoutCanvas;
  updateLayout: (id: string, updates: Partial<LayoutCanvas>) => void;
  deleteLayout: (id: string) => void;

  // Schedule Actions
  addSchedule: (schedule: Omit<ScheduleEvent, 'id'>) => void;
  updateSchedule: (id: string, updates: Partial<ScheduleEvent>) => void;
  deleteSchedule: (id: string) => void;

  // Deployment Actions
  deployLayout: (layoutId: string, targetType: TargetType, targets: string[]) => Promise<void>;
  rollbackDeployment: (deploymentId: string) => void;

  // Audit
  addAuditLog: (action: string, target: string, details: string, status?: 'success' | 'warning' | 'error') => void;
}

const SignageContext = createContext<SignageContextType | undefined>(undefined);

export const SignageProvider: React.FC<{
  children: React.ReactNode;
  session?: CloudSession;
  onSignOut?: () => void;
}> = ({ children, session, onSignOut }) => {
  const [initial] = useState(() => session?.workspace || readLegacyWorkspace(demoWorkspace));
  const [legacy] = useState(() => session ? readLegacyWorkspace(emptyWorkspace) : emptyWorkspace);
  const isCloud = Boolean(session);
  const { workspace, setCollection, update, flush, online, saveStatus } = useWorkspace(initial, session, (message, unauthorized) => {
    showToast(unauthorized ? 'Sign-in required' : 'Cloud save conflict', message, 'warning');
  });
  const screens = isCloud ? workspace.screens.map(screen => ({
    ...screen,
    status: online[screen.id] ? 'online' as const : 'offline' as const,
    lastHeartbeat: online[screen.id] ? new Date(online[screen.id]!).toLocaleString() : 'Waiting for the TV player',
  })) : workspace.screens;
  const { assets, layouts, playlists, schedules, deployments, auditLogs } = workspace;
  const setScreens = setCollection('screens');
  const setAssets = setCollection('assets');
  const setLayouts = setCollection('layouts');
  const setSchedules = setCollection('schedules');
  const setDeployments = setCollection('deployments');
  const setAuditLogs = setCollection('auditLogs');
  const users = session ? [session.user] : INITIAL_USERS;
  const onlineScreens = screens.filter(screen => screen.status === 'online').length;
  const analytics: NetworkAnalytics = {
    ...INITIAL_ANALYTICS,
    totalScreens: screens.length,
    onlineScreens,
    uptimePercent: screens.length ? Number((100 * onlineScreens / screens.length).toFixed(1)) : 0,
    ...(isCloud ? { totalImpressions: 0, bandwidthUsedGb: 0 } : {}),
  };
  const [currentUser, setCurrentUser] = useState<UserAccount>(() => session?.user || INITIAL_USERS[0]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedScreenId, selectScreen] = useState<string | null>(null);
  const [selectedLayoutId, selectLayout] = useState<string | null>(null);
  const selectedScreen = screens.find(screen => screen.id === selectedScreenId) || null;
  const selectedLayout = layouts.find(layout => layout.id === selectedLayoutId) || null;
  const setSelectedScreen = (screen: DeviceScreen | null) => selectScreen(screen?.id ?? null);
  const setSelectedLayout = (layout: LayoutCanvas | null) => selectLayout(layout?.id ?? null);
  const hasLegacyWorkspace = isCloud && Object.values(workspace).every(value => value.length === 0) &&
    Object.values(legacy).some(value => value.length > 0);

  const importLegacyWorkspace = async () => {
    if (!hasLegacyWorkspace) return;
    update(legacy);
    await flush();
    showToast('Browser data imported', 'Screens, media and layouts have been saved to the cloud.', 'success');
  };

  const requestPairCode = async (screenId: string) => {
    await flush();
    return apiRequest<{ code: string; expiresIn: number }>('pair-code', { screenId });
  };

  const signOut = async () => {
    try {
      await flush().catch(error => {
        if (error?.status !== 401) throw error;
      });
      await apiRequest('logout', {});
      onSignOut?.();
    } catch (error) {
      showToast('Sign out failed', error instanceof Error ? error.message : 'Try again.', 'error');
    }
  };

  const loadScenarioPreset = (scenario: 'retail' | 'restaurant' | 'corporate' | 'emergency') => {
    if (isCloud || !layouts.length) return;
    if (scenario === 'retail') {
      const retailLayout = layouts.find(l => l.aspectRatio === '16:9') || layouts[0];
      setScreens(prev => prev.map(s => ({
        ...s,
        assignedLayoutId: retailLayout.id,
        emergencyAlertActive: false
      })));
      showToast('Scenario: Luxury Retail Wall', 'Applied 4K retail showcase layout across all displays.', 'success');
    } else if (scenario === 'restaurant') {
      const menuLayout = layouts.find(l => l.name.includes('Menu')) || layouts[0];
      setScreens(prev => prev.map(s => ({
        ...s,
        assignedLayoutId: menuLayout.id,
        emergencyAlertActive: false
      })));
      showToast('Scenario: Digital Menu Board', 'Activated breakfast & lunch restaurant menu board rotation.', 'success');
    } else if (scenario === 'corporate') {
      const corpLayout = layouts.find(l => l.name.includes('Corporate') || l.name.includes('L-Bar')) || layouts[0];
      setScreens(prev => prev.map(s => ({
        ...s,
        assignedLayoutId: corpLayout.id,
        emergencyAlertActive: false
      })));
      showToast('Scenario: Corporate L-Bar', 'Deployed corporate news and executive lobby ticker.', 'info');
    } else if (scenario === 'emergency') {
      triggerEmergencyBroadcast('🚨 SIMULATED EMERGENCY ALERT: Severe weather advisory in effect. Please seek immediate shelter.');
    }
  };

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (title: string, message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
    setToasts(prev => [...prev, { id, title, message, type }]);

    setTimeout(() => {
      dismissToast(id);
    }, 4500);
  };

  const dismissToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  const addAuditLog = (action: string, target: string, details: string, status: 'success' | 'warning' | 'error' = 'success') => {
    const now = new Date();
    const formatted = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    
    const newLog: AuditLogItem = {
      id: `aud-${crypto.randomUUID()}`,
      timestamp: formatted,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role.replace('_', ' ').toUpperCase(),
      action,
      target,
      details,
      status
    };

    setAuditLogs(prev => [newLog, ...prev]);
  };

  const setCurrentUserRole = (role: UserRole) => {
    if (isCloud) return;
    const found = users.find(u => u.role === role) || {
      ...currentUser,
      role
    };
    setCurrentUser(found);
    showToast('Role Switched', `Switched active perspective to ${role.replace('_', ' ').toUpperCase()}`, 'info');
  };

  const resetAllToDefaults = () => {
    if (isCloud) return;
    update(demoWorkspace);
    setSelectedScreen(null);
    setSelectedLayout(null);
    showToast('System Reset', 'All data restored to factory demo state.', 'success');
  };

  // Screen Actions
  const addScreen = (screenData: Partial<DeviceScreen>): DeviceScreen => {
    const maxNum = screens.reduce((max, s) => {
      const m = s.id.match(/^scr-(\d+)$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    const newId = `scr-${crypto.randomUUID()}`;
    const code = `${Math.floor(100 + Math.random() * 900)}-${Math.floor(100 + Math.random() * 900)}`;
    
    const newScreen: DeviceScreen = {
      id: newId,
      name: screenData.name || `TV Display #${maxNum + 1}`,
      pairingCode: isCloud ? '' : screenData.pairingCode || code,
      status: isCloud ? 'offline' : 'online',
      location: screenData.location || 'HQ Lobby',
      department: screenData.department || 'Operations',
      group: screenData.group || 'Default Group',
      resolution: screenData.resolution || '1920x1080 (Full HD)',
      orientation: screenData.orientation || 'landscape',
      os: screenData.os || 'Android 13 (SignageOS)',
      ipAddress: screenData.ipAddress || `192.168.1.${Math.floor(10 + Math.random() * 200)}`,
      macAddress: `00:1A:79:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}`,
      cpuUsage: Math.floor(15 + Math.random() * 30),
      ramUsage: Math.floor(40 + Math.random() * 35),
      storageUsedGb: 10.4,
      storageTotalGb: 32.0,
      temperatureC: 41.2,
      lastHeartbeat: 'Just now',
      assignedLayoutId: screenData.assignedLayoutId || layouts[0]?.id || '',
      volume: screenData.volume !== undefined ? screenData.volume : 80,
      brightness: screenData.brightness !== undefined ? screenData.brightness : 90,
      screenshotUrl: screenData.screenshotUrl || 'https://images.unsplash.com/photo-1555421689-491a97ff2040?auto=format&fit=crop&w=800&q=80',
      tags: screenData.tags || ['New Display', 'Signage'],
      playbackMode: screenData.playbackMode || 'layout',
      playlistClips: screenData.playlistClips || [],
      loopPlaylist: screenData.loopPlaylist !== undefined ? screenData.loopPlaylist : true,
      overlay: screenData.overlay || {
        enabled: false,
        text: '⚡ LIVE DIGITAL SIGNAGE BROADCAST',
        position: 'bottom',
        backgroundColor: '#0f172a',
        textColor: '#ffffff',
        showClock: true
      }
    };

    setScreens(prev => [newScreen, ...prev]);
    addAuditLog('Add TV', newScreen.name, `TV registered with permanent URL /tv/${newId}`);
    showToast('TV Added', `${newScreen.name} is ready at /tv/${newId}`, 'success');
    return newScreen;
  };

  const updateScreen = (id: string, updates: Partial<DeviceScreen>) => {
    setScreens(prev => prev.map(screen => {
      if (screen.id !== id) return screen;
      const changesAssignment = (updates.assignedLayoutId !== undefined && updates.assignedLayoutId !== screen.assignedLayoutId) ||
        (updates.playbackMode !== undefined && updates.playbackMode !== screen.playbackMode);
      return { ...screen, ...updates, ...(changesAssignment ? { activeDeploymentId: undefined } : {}) };
    }));
    showToast('Screen settings updated', isCloud ? 'Connected TVs pick up saved changes on the next check.' : 'Settings saved in this browser.', 'success');
  };

  const deleteScreen = (id: string) => {
    const screen = screens.find(s => s.id === id);
    setScreens(prev => prev.filter(s => s.id !== id));
    if (selectedScreen?.id === id) setSelectedScreen(null);
    if (screen) {
      addAuditLog('Unpair Screen', screen.name, `Removed hardware device from fleet`);
      showToast('Screen Removed', `${screen.name} has been unregistered.`, 'warning');
    }
  };

  const rebootScreen = (id: string) => {
    const screen = screens.find(s => s.id === id);
    if (!screen) return;

    if (isCloud) {
      updateScreen(id, { playerRestartId: crypto.randomUUID() });
      addAuditLog('Restart Player', screen.name, 'Requested a restart of the TV browser player');
      return;
    }
    updateScreen(id, { status: 'syncing', cpuUsage: 90, lastHeartbeat: 'Rebooting...' });
    showToast('Reboot Signal Sent', `Restart command dispatched to ${screen.name}`, 'info');

    setTimeout(() => {
      updateScreen(id, { status: 'online', cpuUsage: 22, lastHeartbeat: 'Just now' });
      addAuditLog('Device Reboot', screen.name, 'Hardware reboot completed successfully');
      showToast('Device Online', `${screen.name} rebooted and verified heartbeat.`, 'success');
    }, 2800);
  };

  const syncScreen = (id: string) => {
    const screen = screens.find(s => s.id === id);
    if (!screen) return;

    if (isCloud) {
      updateScreen(id, { playerRefreshId: crypto.randomUUID() });
      addAuditLog('Refresh Player', screen.name, 'Requested a reload of the TV playback view');
      return;
    }
    updateScreen(id, { status: 'syncing', lastHeartbeat: 'Syncing assets...' });
    showToast('Payload Dispatched', `Force sync initiated for ${screen.name}`, 'info');

    setTimeout(() => {
      updateScreen(id, { status: 'online', lastHeartbeat: 'Synced just now' });
      addAuditLog('Force Sync', screen.name, 'Content cache refreshed from cloud CDN');
      showToast('Sync Finished', `${screen.name} cache updated to latest layout version.`, 'success');
    }, 2000);
  };

  const triggerEmergencyBroadcast = (message: string, targetScreenIds?: string[]) => {
    setScreens(prev => prev.map(s => {
      if (!targetScreenIds || targetScreenIds.includes(s.id)) {
        return {
          ...s,
          emergencyAlertActive: true,
          emergencyAlertMessage: message
        };
      }
      return s;
    }));

    addAuditLog('Emergency Broadcast', 'Fleet Wide', `Triggered alert: "${message}"`, 'warning');
    showToast('EMERGENCY BROADCAST ACTIVE', 'Priority emergency takeover sent to targeted screens.', 'error');
  };

  const clearEmergencyBroadcast = (targetScreenIds?: string[]) => {
    setScreens(prev => prev.map(s => {
      if (!targetScreenIds || targetScreenIds.includes(s.id)) {
        return {
          ...s,
          emergencyAlertActive: false,
          emergencyAlertMessage: undefined
        };
      }
      return s;
    }));

    addAuditLog('Clear Emergency Alert', 'Fleet Wide', 'Emergency override cleared. Standard rotation restored.');
    showToast('Emergency Alert Cleared', 'Normal playlist layout resumed across all screens.', 'success');
  };

  // Asset Actions
  const addAsset = (assetData: Omit<MediaAsset, 'id' | 'uploadedAt'>): MediaAsset => {
    const newId = `ast-${crypto.randomUUID()}`;
    const today = new Date().toISOString().split('T')[0];

    const newAsset: MediaAsset = {
      ...assetData,
      id: newId,
      uploadedAt: today
    };

    setAssets(prev => [newAsset, ...prev]);
    addAuditLog('Upload Asset', newAsset.name, `New asset (${newAsset.type}) added to ${newAsset.category}`);
    showToast('Asset Uploaded', `${newAsset.name} ready in media library.`, 'success');
    return newAsset;
  };

  const deleteAsset = (id: string) => {
    const asset = assets.find(a => a.id === id);
    if (screens.some(screen => screen.playlistClips?.some(clip => clip.assetId === id)) ||
        layouts.some(layout => layout.zones.some(zone => zone.contentId === id)) ||
        playlists.some(playlist => playlist.items.some(item => item.assetId === id))) {
      showToast('Asset in use', 'Remove this asset from the layouts or playlists that use it first.', 'warning');
      return;
    }
    setAssets(prev => prev.filter(a => a.id !== id));
    if (asset) {
      addAuditLog('Delete Asset', asset.name, `Asset removed from library`);
      showToast('Asset Deleted', `${asset.name} was removed.`, 'info');
    }
  };

  // Layout Actions
  const addLayout = (layoutData: Omit<LayoutCanvas, 'id' | 'createdAt' | 'updatedAt'>): LayoutCanvas => {
    const newId = `lay-${crypto.randomUUID()}`;
    const today = new Date().toISOString().split('T')[0];

    const newLayout: LayoutCanvas = {
      ...layoutData,
      id: newId,
      createdAt: today,
      updatedAt: today
    };

    setLayouts(prev => [newLayout, ...prev]);
    addAuditLog('Create Layout', newLayout.name, `New ${newLayout.aspectRatio} canvas with ${newLayout.zones.length} zones created`);
    showToast('Layout Saved', `${newLayout.name} created successfully.`, 'success');
    return newLayout;
  };

  const updateLayout = (id: string, updates: Partial<LayoutCanvas>) => {
    const today = new Date().toISOString().split('T')[0];
    setLayouts(prev => prev.map(l => l.id === id ? { ...l, ...updates, updatedAt: today } : l));
    showToast('Layout Updated', 'Canvas changes saved.', 'success');
  };

  const deleteLayout = (id: string) => {
    const layout = layouts.find(l => l.id === id);
    if (screens.some(screen => screen.assignedLayoutId === id) || schedules.some(schedule => schedule.layoutId === id) ||
        deployments.some(deployment => deployment.status === 'completed' && Object.values(deployment.previousAssignments || {})
          .some(assignment => assignment.assignedLayoutId === id))) {
      showToast('Layout in use', 'Change the display or schedule assignment before deleting this layout. Saved rollback layouts must be retained.', 'warning');
      return;
    }
    setLayouts(prev => prev.filter(l => l.id !== id));
    if (selectedLayout?.id === id) setSelectedLayout(null);
    if (layout) {
      addAuditLog('Delete Layout', layout.name, 'Layout blueprint removed');
      showToast('Layout Deleted', `${layout.name} removed.`, 'info');
    }
  };

  // Schedule Actions
  const addSchedule = (scheduleData: Omit<ScheduleEvent, 'id'>) => {
    const newId = `sch-${crypto.randomUUID()}`;
    const newSchedule: ScheduleEvent = {
      ...scheduleData,
      id: newId
    };

    setSchedules(prev => [newSchedule, ...prev]);
    addAuditLog('Create Schedule', newSchedule.name, `Scheduled layout playback with ${newSchedule.priority} priority`);
    showToast('Schedule Created', `${newSchedule.name} is now automated.`, 'success');
  };

  const updateSchedule = (id: string, updates: Partial<ScheduleEvent>) => {
    setSchedules(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    showToast('Schedule Updated', 'Automation rule modified.', 'info');
  };

  const deleteSchedule = (id: string) => {
    const sch = schedules.find(s => s.id === id);
    setSchedules(prev => prev.filter(s => s.id !== id));
    if (sch) {
      addAuditLog('Delete Schedule', sch.name, 'Removed scheduled rule');
      showToast('Schedule Deleted', `${sch.name} removed.`, 'info');
    }
  };

  const deployLayout = async (layoutId: string, targetType: TargetType, targets: string[]) => {
    const layout = layouts.find(item => item.id === layoutId);
    const targeted = screens.filter(screen => matchesTarget(screen, targetType, targets));
    if (!layout || !targeted.length) {
      showToast('No deployment created', 'Select a layout and at least one registered display.', 'warning');
      return;
    }
    const now = new Date();
    const id = `dep-${crypto.randomUUID()}`;
    const assignments = Object.fromEntries(targeted.map(screen => [screen.id, {
      assignedLayoutId: screen.assignedLayoutId,
      playbackMode: screen.playbackMode,
      activeDeploymentId: screen.activeDeploymentId,
    }]));
    const newDeployment: DeploymentLog = {
      id, layoutId, layoutName: layout.name, timestamp: now.toLocaleString(),
      publishedBy: currentUser.name,
      targetSummary: `${targetType.toUpperCase()}: ${targets.join(', ') || 'All Fleet Screens'} (${targeted.length} displays)`,
      totalDisplaysTargeted: targeted.length,
      targetScreenIds: targeted.map(screen => screen.id),
      status: 'completed',
      version: `v-${id.slice(4, 12)}`,
      previousAssignments: assignments,
    };
    update(previous => ({
      ...previous,
      deployments: [newDeployment, ...previous.deployments],
      screens: previous.screens.map(screen => Object.prototype.hasOwnProperty.call(assignments, screen.id) ? {
        ...screen, assignedLayoutId: layout.id, playbackMode: 'layout', activeDeploymentId: id,
      } : screen),
    }));
    addAuditLog('Deploy Layout', layout.name, `Assigned layout to ${targeted.length} display(s)`);
    try {
      await flush();
      showToast('Deployment saved', 'Connected TVs pick up the assignment on their next check.', 'success');
    } catch {
      showToast('Deployment needs attention', 'Check the cloud save status before verifying playback.', 'warning');
    }
  };

  const rollbackDeployment = async (deploymentId: string) => {
    const deployment = deployments.find(item => item.id === deploymentId);
    const previousAssignments = deployment?.previousAssignments;
    if (!deployment || deployment.status !== 'completed' || !previousAssignments) {
      showToast('Rollback unavailable', 'This deployment has no saved previous configuration.', 'warning');
      return;
    }
    const targeted = screens.filter(screen => deployment.targetScreenIds.includes(screen.id));
    if (!targeted.length || targeted.some(screen => screen.activeDeploymentId !== deployment.id)) {
      showToast('Rollback unavailable', 'A newer assignment or manual change is active. Roll back the newer deployment first.', 'warning');
      return;
    }
    update(previous => ({
      ...previous,
      screens: previous.screens.map(screen => {
        if (!targeted.some(target => target.id === screen.id)) return screen;
        const assignment = previousAssignments[screen.id];
        return { ...screen, ...assignment, playbackMode: assignment.playbackMode, activeDeploymentId: assignment.activeDeploymentId };
      }),
      deployments: previous.deployments.map(item => item.id === deploymentId ? { ...item, status: 'rolled_back' } : item),
    }));
    addAuditLog('Rollback Deployment', deployment.layoutName, `Restored the previous assignment to ${targeted.length} display(s)`);
    try {
      await flush();
      showToast('Rollback saved', 'The previous playback settings were restored.', 'success');
    } catch {
      showToast('Rollback needs attention', 'Check the cloud save status before verifying playback.', 'warning');
    }
  };

  return (
    <SignageContext.Provider
      value={{
        screens,
        assets,
        layouts,
        playlists,
        schedules,
        deployments,
        users,
        auditLogs,
        analytics,
        currentUser,
        activeTab,
        selectedScreen,
        selectedLayout,
        toasts,
        setSelectedScreen,
        setSelectedLayout,
        loadScenarioPreset,
        isCloud,
        saveStatus,
        hasLegacyWorkspace,
        importLegacyWorkspace,
        requestPairCode,
        signOut,
        setActiveTab,
        setCurrentUserRole,
        showToast,
        dismissToast,
        resetAllToDefaults,
        addScreen,
        updateScreen,
        deleteScreen,
        rebootScreen,
        syncScreen,
        triggerEmergencyBroadcast,
        clearEmergencyBroadcast,
        addAsset,
        deleteAsset,
        addLayout,
        updateLayout,
        deleteLayout,
        addSchedule,
        updateSchedule,
        deleteSchedule,
        deployLayout,
        rollbackDeployment,
        addAuditLog
      }}
    >
      {children}
    </SignageContext.Provider>
  );
};

export const useSignage = () => {
  const context = useContext(SignageContext);
  if (!context) {
    throw new Error('useSignage must be used within a SignageProvider');
  }
  return context;
};
