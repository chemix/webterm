/* Vstupní data pro první naplnění SQLite tabulky templates.
   Po prvním seedu se z tohoto pole už nikdy nečte za běhu — runtime
   používá DB. Pokud chceš změnit šablonu, uprav ji v UI; tenhle seznam
   slouží jen jako výchozí stav pro čerstvou instalaci.  */

export type SeedTemplate = {
  label: string;
  command: string;
  description: string;
  example: string;
  category: string;
  tags: string[];
  shortcut?: string;
};

export const seedTemplates: SeedTemplate[] = [
  {
    label: "WP cache flush",
    command: "wp cache flush",
    description: "Vyčistí objektovou cache WordPressu přes WP-CLI.",
    example: "wp cache flush",
    category: "WordPress",
    tags: ["cache", "wp-cli", "safe"],
    shortcut: "⌘1",
  },
  {
    label: "WP transient cleanup",
    command: "wp transient delete --expired",
    description: "Smaže expirované transienty, které často bobtnají v DB.",
    example: "wp transient delete --expired",
    category: "WordPress",
    tags: ["database", "cleanup", "transients"],
  },
  {
    label: "WP plugin list",
    command: "wp plugin list --status=active",
    description: "Vypíše aktivní pluginy a jejich stav.",
    example: "wp plugin list --status=active",
    category: "WordPress",
    tags: ["plugins", "audit", "wp-cli"],
  },
  {
    label: "WP cron events",
    command: "wp cron event list --fields=hook,next_run_relative,recurrence",
    description: "Ukáže naplánované WP-Cron úlohy a jejich další běh.",
    example: "wp cron event list",
    category: "WordPress",
    tags: ["cron", "jobs", "diagnostics"],
  },
  {
    label: "Nette cache purge",
    command: "rm -rf temp/cache/*",
    description: "Vyčistí běžnou Nette cache v aktuálním projektu.",
    example: "rm -rf temp/cache/*",
    category: "Nette",
    tags: ["cache", "temp", "cleanup"],
    shortcut: "⌘2",
  },
  {
    label: "Nette log tail",
    command: "tail -n 120 log/*.log 2>/dev/null || tail -n 120 temp/log/*.log",
    description: "Zobrazí poslední řádky Nette logů.",
    example: "tail -n 120 log/*.log",
    category: "Nette",
    tags: ["logs", "tracy", "errors"],
  },
  {
    label: "Nette permissions",
    command:
      "find temp log -type d -exec chmod 775 {} + 2>/dev/null; find temp log -type f -exec chmod 664 {} + 2>/dev/null",
    description: "Srovná práva pro zapisovatelné Nette adresáře temp/log.",
    example: "find temp log -type d -exec chmod 775 {} +",
    category: "Nette",
    tags: ["permissions", "deploy", "temp"],
  },
  {
    label: "Load & memory",
    command: "uptime && free -h && ps aux --sort=-%mem | head -n 12",
    description: "Rychlý přehled loadu, RAM a procesů podle paměti.",
    example: "uptime && free -h",
    category: "System performance",
    tags: ["load", "memory", "processes"],
    shortcut: "⌘3",
  },
  {
    label: "Disk usage",
    command:
      "df -h && du -sh . 2>/dev/null && du -h --max-depth=1 . 2>/dev/null | sort -h | tail -n 12",
    description: "Volné místo a největší složky v aktuálním projektu.",
    example: "df -h && du -sh .",
    category: "System performance",
    tags: ["disk", "du", "storage"],
  },
  {
    label: "CPU hot processes",
    command: "ps aux --sort=-%cpu | head -n 15",
    description: "Procesy s nejvyšším aktuálním vytížením CPU.",
    example: "ps aux --sort=-%cpu | head",
    category: "System performance",
    tags: ["cpu", "processes", "top"],
  },
  {
    label: "MySQL processlist",
    command: "mysql -e 'SHOW FULL PROCESSLIST\\G'",
    description: "Aktuálně běžící MySQL dotazy a jejich stav.",
    example: "mysql -e 'SHOW FULL PROCESSLIST\\G'",
    category: "MySQL analytics",
    tags: ["mysql", "queries", "debug"],
    shortcut: "⌘4",
  },
  {
    label: "MySQL slow queries",
    command:
      "mysql -e \"SHOW VARIABLES LIKE 'slow_query_log%'; SHOW VARIABLES LIKE 'long_query_time';\"",
    description: "Zkontroluje nastavení slow query logu.",
    example: "mysql -e \"SHOW VARIABLES LIKE 'slow_query_log%';\"",
    category: "MySQL analytics",
    tags: ["slow-log", "performance", "mysql"],
  },
  {
    label: "MySQL table sizes",
    command:
      "mysql -e \"SELECT table_schema AS db, table_name, ROUND((data_length+index_length)/1024/1024,2) AS mb FROM information_schema.tables WHERE table_schema NOT IN ('mysql','performance_schema','information_schema','sys') ORDER BY mb DESC LIMIT 20;\"",
    description: "Najde největší tabulky napříč aplikačními databázemi.",
    example: "mysql -e \"SELECT table_schema, table_name ...\"",
    category: "MySQL analytics",
    tags: ["tables", "size", "database"],
  },
  {
    label: "Docker ps",
    command: "docker ps --format 'table {{.Names}}\\t{{.Status}}\\t{{.Ports}}'",
    description: "Kompaktní seznam běžících kontejnerů.",
    example: "docker ps --format 'table {{.Names}}\\t{{.Status}}'",
    category: "Docker",
    tags: ["containers", "status", "docker"],
    shortcut: "⌘5",
  },
  {
    label: "Docker compose logs",
    command: "docker compose logs --tail=120",
    description: "Poslední logy aktuálního compose projektu.",
    example: "docker compose logs --tail=120",
    category: "Docker",
    tags: ["logs", "compose", "debug"],
  },
  {
    label: "Docker disk cleanup preview",
    command: "docker system df",
    description: "Ukáže využití Docker storage bez mazání.",
    example: "docker system df",
    category: "Docker",
    tags: ["disk", "cleanup", "safe"],
  },
  {
    label: "Nginx config test",
    command: "sudo nginx -t",
    description: "Ověří syntaxi Nginx konfigurace před reloadem.",
    example: "sudo nginx -t",
    category: "Nginx stats",
    tags: ["config", "safe", "nginx"],
    shortcut: "⌘6",
  },
  {
    label: "Nginx error tail",
    command: "tail -n 120 /var/log/nginx/error.log",
    description: "Poslední chyby z hlavního Nginx error logu.",
    example: "tail -n 120 /var/log/nginx/error.log",
    category: "Nginx stats",
    tags: ["logs", "errors", "nginx"],
  },
  {
    label: "Nginx status hits",
    command:
      "awk '{print $7}' /var/log/nginx/access.log | sort | uniq -c | sort -nr | head -n 20",
    description: "Nejčastější URL v access logu podle počtu hitů.",
    example: "awk '{print $7}' /var/log/nginx/access.log | sort | uniq -c",
    category: "Nginx stats",
    tags: ["access-log", "traffic", "analytics"],
  },
];
