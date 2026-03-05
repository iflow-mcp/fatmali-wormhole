// Database layer for Wormhole - Simplified in-memory version
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { TimelineEvent, Config, QueryResult, Session, KnowledgeObject, KnowledgeType, SearchIntent, KnowledgeSearchResult } from './types.js';
import { getWormholeDir, getArchiveDir } from './config.js';

// In-memory database
interface MemoryDatabase {
  timeline: TimelineEvent[];
  sessions: Session[];
  knowledge_objects: KnowledgeObject[];
}

let memoryDb: MemoryDatabase = {
  timeline: [],
  sessions: [],
  knowledge_objects: []
};

let nextId = 1;
let nextKnowledgeId = 1;

// In-memory active sessions per project
const activeSessions = new Map<string, string>();

export function initDatabase(): any {
  // Initialize empty database
  return { close: () => {} };
}

export function getDatabase(): any {
  return {
    exec: (sql: string) => {
      // No-op for in-memory DB
    },
    prepare: (sql: string) => {
      return {
        all: (...args: any[]) => {
          // Handle SELECT queries
          if (sql.includes('SELECT') && sql.includes('FROM timeline')) {
            let result = [...memoryDb.timeline];
            
            // Handle WHERE clauses
            if (sql.includes('WHERE')) {
              const conditions = sql.match(/WHERE\s+(.+?)(?:\s+ORDER|\s+GROUP|\s+LIMIT|$)/is);
              if (conditions) {
                const whereClause = conditions[1];
                
                // Handle project_path filter
                const projectMatch = whereClause.match(/project_path\s*=\s*([^,\s]+)/);
                if (projectMatch && args.length > 0) {
                  const projectPath = projectMatch[1].replace(/[?']/g, '').trim();
                  if (projectPath === '?') {
                    result = result.filter(e => e.project_path === args[0]);
                  } else {
                    result = result.filter(e => e.project_path === projectPath);
                  }
                }
                
                // Handle session_id filter
                const sessionMatch = whereClause.match(/session_id\s*IN\s*\(([^)]+)\)/);
                if (sessionMatch && args.length > 0) {
                  result = result.filter(e => e.session_id && args.includes(e.session_id));
                }
                
                // Handle action type filter
                const actionMatch = whereClause.match(/action\s*=\s*'([^']+)'/);
                if (actionMatch) {
                  result = result.filter(e => e.action === actionMatch[1]);
                }
                
                // Handle timestamp filter
                const timestampMatch = whereClause.match(/timestamp\s*>\s*(\d+)/);
                if (timestampMatch) {
                  const cutoff = parseInt(timestampMatch[1]);
                  result = result.filter(e => e.timestamp > cutoff);
                }
              }
            }
            
            // Handle ORDER BY
            if (sql.includes('ORDER BY timestamp DESC')) {
              result.sort((a, b) => b.timestamp - a.timestamp);
            } else if (sql.includes('ORDER BY timestamp ASC')) {
              result.sort((a, b) => a.timestamp - b.timestamp);
            }
            
            // Handle LIMIT
            const limitMatch = sql.match(/LIMIT\s+(\d+)/);
            if (limitMatch) {
              result = result.slice(0, parseInt(limitMatch[1]));
            }
            
            return result;
          }
          
          if (sql.includes('SELECT') && sql.includes('FROM sessions')) {
            let result = [...memoryDb.sessions];
            
            const whereClause = sql.match(/WHERE\s+(.+?)(?:\s+ORDER|\s+GROUP|\s+LIMIT|$)/is);
            if (whereClause) {
              const conditions = whereClause[1];
              
              const projectMatch = conditions.match(/project_path\s*=\s*([^,\s]+)/);
              if (projectMatch && args.length > 0) {
                const projectPath = projectMatch[1].replace(/[?']/g, '').trim();
                if (projectPath === '?') {
                  result = result.filter(s => s.project_path === args[0]);
                } else {
                  result = result.filter(s => s.project_path === projectPath);
                }
              }
              
              if (conditions.includes('active = true')) {
                result = result.filter(s => s.active === true);
              }
              
              if (conditions.includes('id = ?')) {
                result = result.filter(s => s.id === args[1]);
              }
            }
            
            if (sql.includes('ORDER BY started_at DESC')) {
              result.sort((a, b) => b.started_at - a.started_at);
            }
            
            const limitMatch = sql.match(/LIMIT\s+(\d+)/);
            if (limitMatch) {
              result = result.slice(0, parseInt(limitMatch[1]));
            }
            
            return result;
          }
          
          if (sql.includes('SELECT') && sql.includes('FROM knowledge_objects')) {
            let result = [...memoryDb.knowledge_objects];
            
            const whereClause = sql.match(/WHERE\s+(.+?)(?:\s+ORDER|\s+GROUP|\s+LIMIT|$)/is);
            if (whereClause) {
              const conditions = whereClause[1];
              
              const projectMatch = conditions.match(/project_path\s*=\s*([^,\s]+)/);
              if (projectMatch && args.length > 0) {
                const projectPath = projectMatch[1].replace(/[?']/g, '').trim();
                if (projectPath === '?') {
                  result = result.filter(k => k.project_path === args[0]);
                } else {
                  result = result.filter(k => k.project_path === projectPath);
                }
              }
              
              const typeMatch = conditions.match(/knowledge_type\s*=\s*([^,\s]+)/);
              if (typeMatch && args.length > 1) {
                result = result.filter(k => k.knowledge_type === args[1]);
              }
            }
            
            if (sql.includes('ORDER BY confidence DESC')) {
              result.sort((a, b) => b.confidence - a.confidence);
            } else if (sql.includes('ORDER BY created_at DESC')) {
              result.sort((a, b) => b.created_at - a.created_at);
            }
            
            return result;
          }
          
          if (sql.includes('SELECT COUNT(*)')) {
            if (sql.includes('FROM timeline')) {
              return [{ count: memoryDb.timeline.length }];
            }
            if (sql.includes('FROM knowledge_objects')) {
              const whereClause = sql.match(/WHERE\s+(.+?)(?:\s+ORDER|\s+GROUP|\s+LIMIT|$)/is);
              if (whereClause) {
                const conditions = whereClause[1];
                const projectMatch = conditions.match(/project_path\s*=\s*([^,\s]+)/);
                if (projectMatch && args.length > 0) {
                  const projectPath = projectMatch[1].replace(/[?']/g, '').trim();
                  if (projectPath === '?') {
                    const count = memoryDb.knowledge_objects.filter(k => 
                      k.project_path === args[0] && 
                      k.knowledge_type === args[1] && 
                      k.title === args[2]
                    ).length;
                    return [{ count }];
                  }
                }
              }
              return [{ count: 0 }];
            }
            return [{ count: 0 }];
          }
          
          if (sql.includes('SELECT') && sql.includes('tags FROM timeline')) {
            const result = memoryDb.timeline.filter(e => e.tags);
            return result.map(e => ({ tags: e.tags }));
          }
          
          if (sql.includes('SELECT id FROM timeline') && sql.includes('isolated = 1')) {
            const projectPath = args[0];
            const result = memoryDb.timeline
              .filter(e => e.project_path === projectPath && e.isolated === true)
              .sort((a, b) => b.timestamp - a.timestamp)
              .slice(0, 1);
            return result;
          }
          
          return [];
        },
        get: (...args: any[]) => {
          if (sql.includes('FROM sessions') && sql.includes('WHERE id = ?')) {
            return memoryDb.sessions.find(s => s.id === args[0]) || null;
          }
          if (sql.includes('FROM sessions') && sql.includes('WHERE id =')) {
            const idMatch = sql.match(/id\s*=\s*'?([^']+)'?/);
            if (idMatch) {
              return memoryDb.sessions.find(s => s.id === idMatch[1]) || null;
            }
          }
          if (sql.includes('SELECT COUNT(*)') && sql.includes('FROM knowledge_objects')) {
            const projectPath = args[0];
            const type = args[1];
            const title = args[2];
            const count = memoryDb.knowledge_objects.filter(k => 
              k.project_path === projectPath && 
              k.knowledge_type === type && 
              k.title === title
            ).length;
            return { count };
          }
          return null;
        },
        run: (...args: any[]) => {
          // Handle INSERT
          if (sql.includes('INSERT INTO timeline')) {
            const newEvent: TimelineEvent = {
              id: nextId++,
              agent_id: args[0],
              action: args[1],
              payload: args[2],
              timestamp: args[3],
              project_path: args[4],
              isolated: args[5],
              session_id: args[6] || null,
              tags: args[7] || null,
              rejected: false
            };
            memoryDb.timeline.push(newEvent);
            return { lastInsertRowid: newEvent.id, changes: 1 };
          }
          
          if (sql.includes('INSERT INTO sessions')) {
            const newSession: Session = {
              id: args[0],
              name: args[1],
              project_path: args[2],
              description: args[3],
              started_at: args[4],
              started_by: args[5],
              active: true,
              ended_at: null,
              summary: null
            };
            memoryDb.sessions.push(newSession);
            return { lastInsertRowid: newSession.id, changes: 1 };
          }
          
          if (sql.includes('INSERT INTO knowledge_objects')) {
            const newKnowledge: KnowledgeObject = {
              id: nextKnowledgeId++,
              project_path: args[0],
              knowledge_type: args[1],
              title: args[2],
              content: args[3],
              source_event_id: args[4],
              confidence: args[5],
              created_at: args[6],
              metadata: args[7] || null
            };
            memoryDb.knowledge_objects.push(newKnowledge);
            return { lastInsertRowid: newKnowledge.id, changes: 1 };
          }
          
          // Handle UPDATE
          if (sql.includes('UPDATE sessions') && sql.includes('SET ended_at')) {
            const sessionId = args[2];
            const session = memoryDb.sessions.find(s => s.id === sessionId);
            if (session) {
              session.ended_at = args[0];
              session.summary = args[1];
              session.active = false;
            }
            return { changes: 1 };
          }
          
          // Handle DELETE
          if (sql.includes('DELETE FROM timeline')) {
            if (sql.includes('WHERE timestamp < ?')) {
              const cutoff = args[0];
              const initialLength = memoryDb.timeline.length;
              memoryDb.timeline = memoryDb.timeline.filter(e => e.timestamp >= cutoff);
              return { changes: initialLength - memoryDb.timeline.length };
            }
            if (sql.includes('WHERE project_path = ?')) {
              const projectPath = args[0];
              const initialLength = memoryDb.timeline.length;
              memoryDb.timeline = memoryDb.timeline.filter(e => e.project_path !== projectPath);
              return { changes: initialLength - memoryDb.timeline.length };
            }
            if (sql.includes('WHERE session_id = ?')) {
              const sessionId = args[0];
              const initialLength = memoryDb.timeline.length;
              memoryDb.timeline = memoryDb.timeline.filter(e => e.session_id !== sessionId);
              return { changes: initialLength - memoryDb.timeline.length };
            }
            if (!sql.includes('WHERE')) {
              const initialLength = memoryDb.timeline.length;
              memoryDb.timeline = [];
              return { changes: initialLength };
            }
          }
          
          if (sql.includes('DELETE FROM sessions')) {
            if (sql.includes('WHERE ended_at IS NOT NULL AND ended_at < ?')) {
              const cutoff = args[0];
              const initialLength = memoryDb.sessions.length;
              memoryDb.sessions = memoryDb.sessions.filter(s => !(s.ended_at && s.ended_at < cutoff));
              return { changes: initialLength - memoryDb.sessions.length };
            }
            if (sql.includes('WHERE project_path = ?')) {
              const projectPath = args[0];
              const initialLength = memoryDb.sessions.length;
              memoryDb.sessions = memoryDb.sessions.filter(s => s.project_path !== projectPath);
              return { changes: initialLength - memoryDb.sessions.length };
            }
            if (sql.includes('WHERE id = ?')) {
              const sessionId = args[0];
              const initialLength = memoryDb.sessions.length;
              memoryDb.sessions = memoryDb.sessions.filter(s => s.id !== sessionId);
              return { changes: initialLength - memoryDb.sessions.length };
            }
          }
          
          return { changes: 0 };
        }
      };
    }
  };
}

export function resetDatabase(): void {
  memoryDb = {
    timeline: [],
    sessions: [],
    knowledge_objects: []
  };
  nextId = 1;
  nextKnowledgeId = 1;
  activeSessions.clear();
}

// === Timeline Events ===

export function addEvent(
    agent_id: string,
    action: string,
    payload: string,
    project_path: string,
    isolated: boolean = false,
    session_id: string | null = null,
    tags: string[] = []
): number {
    const timestamp = Date.now();

    // Store tags as JSON array (handles tags with commas)
    const tagsStr = tags.length > 0 ? JSON.stringify(tags) : null;

    const newEvent: TimelineEvent = {
      id: nextId++,
      agent_id,
      action,
      payload,
      timestamp,
      project_path,
      isolated: isolated,
      session_id,
      tags: tagsStr,
      rejected: false
    };
    
    memoryDb.timeline.push(newEvent);
    return newEvent.id;
}

export function getRecentEvents(
    project_path: string,
    limit: number = 5,
    since_cursor: string | null = null,
    action_types: string[] | null = null,
    tags: string[] | null = null
): QueryResult {
    let result = memoryDb.timeline.filter(e => e.project_path === project_path);

    // Handle cursor-based pagination
    if (since_cursor) {
        const cursorId = parseInt(since_cursor.replace('evt_', ''), 10);
        if (!isNaN(cursorId)) {
            result = result.filter(e => e.id > cursorId);
        }
    }

    // Handle action type filtering
    if (action_types && action_types.length > 0) {
        result = result.filter(e => action_types.includes(e.action));
    }

    // Handle tag filtering - check if any of the specified tags are present
    if (tags && tags.length > 0) {
        result = result.filter(e => {
            if (!e.tags) return false;
            try {
                const eventTags = JSON.parse(e.tags);
                return tags.some(tag => eventTags.includes(tag));
            } catch {
                return false;
            }
        });
    }

    // Find the most recent isolation boundary
    const isolation = memoryDb.timeline
        .filter(e => e.project_path === project_path && e.isolated === true)
        .sort((a, b) => b.timestamp - a.timestamp)[0];

    if (isolation) {
        result = result.filter(e => e.id >= isolation.id);
    }

    result.sort((a, b) => a.timestamp - b.timestamp);
    result = result.slice(0, limit);

    // Generate cursor from the latest event
    const cursor = result.length > 0 ? `evt_${result[result.length - 1].id}` : null;

    return { events: result, cursor };
}

export function getEventsBySessions(sessionIds: string[]): TimelineEvent[] {
    if (sessionIds.length === 0) return [];

    return memoryDb.timeline
        .filter(e => e.session_id && sessionIds.includes(e.session_id))
        .sort((a, b) => a.timestamp - b.timestamp);
}

export function getConflicts(
    project_path: string,
    time_window_mins: number = 60,
    files: string[] | null = null
): Map<string, TimelineEvent[]> {
    const cutoff = Date.now() - (time_window_mins * 60 * 1000);

    const rows = memoryDb.timeline.filter(e => 
        e.project_path === project_path && 
        e.timestamp > cutoff && 
        e.action === 'file_edit'
    );

    // Group by file path
    const fileEdits = new Map<string, TimelineEvent[]>();

    for (const event of rows) {
        try {
            const payload = JSON.parse(event.payload);
            const filePath = payload.file_path;

            if (!filePath) continue;
            if (files && !files.some(f => filePath.includes(f))) continue;

            if (!fileEdits.has(filePath)) {
                fileEdits.set(filePath, []);
            }
            fileEdits.get(filePath)!.push(event);
        } catch {
            continue;
        }
    }

    // Filter to only files with multiple agents
    const conflicts = new Map<string, TimelineEvent[]>();

    for (const [filePath, events] of fileEdits) {
        const agents = new Set(events.map(e => e.agent_id));
        if (agents.size > 1) {
            conflicts.set(filePath, events);
        }
    }

    return conflicts;
}

// === Cleanup ===

export function cleanupOldEvents(config: Config): number {
    const cutoff = Date.now() - (config.retention_hours * 60 * 60 * 1000);

    if (config.archive_before_delete) {
        archiveOldEvents(cutoff);
    }

    const initialLength = memoryDb.timeline.length;
    memoryDb.timeline = memoryDb.timeline.filter(e => e.timestamp >= cutoff);
    
    // Also cleanup old sessions
    memoryDb.sessions = memoryDb.sessions.filter(s => !(s.ended_at && s.ended_at < cutoff));

    return initialLength - memoryDb.timeline.length;
}

export function cleanupByScope(
    scope: 'all' | 'project' | 'session',
    project_path?: string,
    session_id?: string,
    archive: boolean = false
): number {
    let initialLength = memoryDb.timeline.length;

    switch (scope) {
        case 'all':
            if (archive) archiveOldEvents(Date.now());
            memoryDb.timeline = [];
            memoryDb.sessions = [];
            break;
        case 'project':
            if (!project_path) throw new Error('project_path required for project scope');
            if (archive) archiveProjectEvents(project_path);
            memoryDb.timeline = memoryDb.timeline.filter(e => e.project_path !== project_path);
            memoryDb.sessions = memoryDb.sessions.filter(s => s.project_path !== project_path);
            break;
        case 'session':
            if (!session_id) throw new Error('session_id required for session scope');
            if (archive) archiveSessionEvents(session_id);
            memoryDb.timeline = memoryDb.timeline.filter(e => e.session_id !== session_id);
            memoryDb.sessions = memoryDb.sessions.filter(s => s.id !== session_id);
            break;
        default:
            throw new Error(`Unknown scope: ${scope}`);
    }

    return initialLength - memoryDb.timeline.length;
}

function archiveOldEvents(beforeTimestamp: number): void {
    const archiveDir = getArchiveDir();

    const rows = memoryDb.timeline.filter(e => e.timestamp < beforeTimestamp);

    if (rows.length === 0) return;

    const filename = `archive-${Date.now()}.json`;
    const filepath = path.join(archiveDir, filename);

    fs.writeFileSync(filepath, JSON.stringify(rows, null, 2));
}

function archiveProjectEvents(project_path: string): void {
    const archiveDir = getArchiveDir();

    const rows = memoryDb.timeline.filter(e => e.project_path === project_path);

    if (rows.length === 0) return;

    const safePath = project_path.replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `archive-${safePath}-${Date.now()}.json`;
    const filepath = path.join(archiveDir, filename);

    fs.writeFileSync(filepath, JSON.stringify(rows, null, 2));
}

function archiveSessionEvents(session_id: string): void {
    const archiveDir = getArchiveDir();

    const rows = memoryDb.timeline.filter(e => e.session_id === session_id);

    if (rows.length === 0) return;

    const filename = `archive-session-${session_id}-${Date.now()}.json`;
    const filepath = path.join(archiveDir, filename);

    fs.writeFileSync(filepath, JSON.stringify(rows, null, 2));
}

// === Sessions ===

export function createSession(
    project_path: string,
    started_by: string,
    name?: string,
    description?: string
): string {
    const id = crypto.randomUUID();
    const started_at = Date.now();

    const newSession: Session = {
      id,
      name: name || null,
      project_path,
      description: description || null,
      started_at,
      started_by,
      active: true,
      ended_at: null,
      summary: null
    };
    
    memoryDb.sessions.push(newSession);
    
    // Set newly created session as active
    setActiveSession(project_path, id);
    
    return id;
}

export function getSession(session_id: string): Session | null {
    return memoryDb.sessions.find(s => s.id === session_id) || null;
}

export function listSessions(
    project_path: string,
    active_only: boolean = true,
    limit: number = 10
): Session[] {
    let result = memoryDb.sessions.filter(s => s.project_path === project_path);
    
    if (active_only) {
        result = result.filter(s => s.active === true);
    }
    
    result.sort((a, b) => b.started_at - a.started_at);
    return result.slice(0, limit);
}

export function endSession(session_id: string, summary?: string): void {
    const session = memoryDb.sessions.find(s => s.id === session_id);
    if (session) {
        session.ended_at = Date.now();
        session.summary = summary || null;
        session.active = false;
    }
}

export function setActiveSession(project_path: string, session_id: string): void {
    activeSessions.set(project_path, session_id);
}

export function getActiveSession(project_path: string): Session | null {
    const sessionId = activeSessions.get(project_path);
    if (!sessionId) return null;
    return getSession(sessionId);
}

// === Tags ===

export function getAllTags(project_path: string, with_counts: boolean = true): Map<string, number> | string[] {
    const rows = memoryDb.timeline.filter(e => e.project_path === project_path && e.tags);

    const tagMap = new Map<string, number>();

    for (const row of rows) {
        try {
            const tags = JSON.parse(row.tags!) as string[];
            for (const tag of tags) {
                if (tag) {
                    tagMap.set(tag, (tagMap.get(tag) || 0) + 1);
                }
            }
        } catch {
            // Skip invalid JSON
            const tags = row.tags!.split(',');
            for (const tag of tags) {
                const trimmed = tag.trim();
                if (trimmed) {
                    tagMap.set(trimmed, (tagMap.get(trimmed) || 0) + 1);
                }
            }
        }
    }

    if (with_counts) {
        return tagMap;
    }

    return Array.from(tagMap.keys()).sort();
}

// === Utils ===

export function getDatabaseSize(): number {
    const dbPath = path.join(getWormholeDir(), 'timeline.db');
    try {
        const stats = fs.statSync(dbPath);
        return stats.size;
    } catch {
        return 0;
    }
}

export function getEventCount(): number {
    return memoryDb.timeline.length;
}

// === Knowledge Objects ===

export function createKnowledgeObject(
    project_path: string,
    knowledge_type: KnowledgeType,
    title: string,
    content: string,
    source_event_id: number | null,
    confidence: number = 1.0,
    metadata?: Record<string, any>
): number {
    const created_at = Date.now();
    const metadataStr = metadata ? JSON.stringify(metadata) : null;

    const newKnowledge: KnowledgeObject = {
      id: nextKnowledgeId++,
      project_path,
      knowledge_type,
      title,
      content,
      source_event_id,
      confidence,
      created_at,
      metadata: metadataStr
    };
    
    memoryDb.knowledge_objects.push(newKnowledge);
    return newKnowledge.id;
}

export function getKnowledgeObjects(
    project_path: string,
    knowledge_type?: KnowledgeType
): KnowledgeObject[] {
    let result = memoryDb.knowledge_objects.filter(k => k.project_path === project_path);
    
    if (knowledge_type) {
        result = result.filter(k => k.knowledge_type === knowledge_type);
    }
    
    result.sort((a, b) => b.created_at - a.created_at);
    return result;
}

export function knowledgeObjectExists(
    project_path: string,
    knowledge_type: KnowledgeType,
    title: string
): boolean {
    return memoryDb.knowledge_objects.some(k => 
        k.project_path === project_path && 
        k.knowledge_type === knowledge_type && 
        k.title === title
    );
}

export function getEventsForKnowledgeGeneration(
    project_path: string,
    since?: number
): TimelineEvent[] {
    let result = memoryDb.timeline.filter(e => e.project_path === project_path && e.rejected === false);
    
    if (since) {
        result = result.filter(e => e.timestamp > since);
    }
    
    result.sort((a, b) => a.timestamp - b.timestamp);
    return result;
}

// Intent to preferred knowledge types mapping
const INTENT_TYPE_PRIORITY: Record<SearchIntent, KnowledgeType[]> = {
    debugging: ['pitfall', 'constraint'],
    feature: ['decision', 'convention'],
    refactor: ['convention', 'constraint'],
    test: ['pitfall'],
    unknown: [],
};

export function searchProjectKnowledge(
    project_path: string,
    intent: SearchIntent,
    query?: string,
    maxResults: number = 10
): KnowledgeSearchResult[] {
    let knowledgeObjects = memoryDb.knowledge_objects.filter(k => k.project_path === project_path);
    
    // Apply query filtering if provided
    if (query && query.trim()) {
        const queryLower = query.toLowerCase().trim();
        const queryTerms = queryLower.split(/\s+/).filter(t => t.length > 0);
        
        knowledgeObjects = knowledgeObjects.filter(obj => {
            const titleLower = obj.title.toLowerCase();
            const contentLower = obj.content.toLowerCase();
            
            return queryTerms.some(term => 
                titleLower.includes(term) || contentLower.includes(term)
            );
        });
    }
    
    // Get preferred types for this intent
    const preferredTypes = INTENT_TYPE_PRIORITY[intent] || [];
    
    // Score and sort knowledge objects
    const scored = knowledgeObjects.map(obj => {
        let score = obj.confidence;
        
        const typeIndex = preferredTypes.indexOf(obj.knowledge_type);
        if (typeIndex !== -1) {
            score += (2.0 - typeIndex * 0.5);
        }
        
        if (query && query.trim()) {
            const queryLower = query.toLowerCase().trim();
            if (obj.title.toLowerCase().includes(queryLower)) {
                score += 0.5;
            }
        }
        
        return { obj, score };
    });
    
    scored.sort((a, b) => {
        if (b.score !== a.score) {
            return b.score - a.score;
        }
        return a.obj.id - b.obj.id;
    });
    
    return scored
        .slice(0, maxResults)
        .map(({ obj }) => ({
            type: obj.knowledge_type,
            summary: obj.title,
            confidence: obj.confidence,
        }));
}