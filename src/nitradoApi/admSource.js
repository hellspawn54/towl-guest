const { listAdmFiles, downloadAdmFile } = require("./nitrado");
const ftp = require("basic-ftp");
const fs = require("fs");
const path = require("path");
const os = require("os");

let cachedFtpAdmPath = null;
let cachedFtpAdmPathExpires = 0;
let warnedBadConfiguredPath = false;

function parseAdmTimestamp(filename) {
    const match = filename.match(/(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})/);
    if (!match) return 0;

    const [, datePart, timePart] = match;
    const [year, month, day] = datePart.split("-").map(Number);
    const [hour, minute, second] = timePart.split("-").map(Number);
    return Date.UTC(year, month - 1, day, hour, minute, second);
}

async function findNewestAdmFile(client) {
    const candidates = [];
    const dirs = [
        process.env.ADM_LOG_DIR,
        "/dayzxb/config",
        "/dayzxb",
    ].filter(Boolean);

    for (const dir of dirs) {
        try {
            const files = await client.list(dir);
            for (const file of files) {
                if (!file.isFile || !file.name.toLowerCase().endsWith(".adm")) continue;
                candidates.push({
                    path: `${dir.replace(/\/$/, "")}/${file.name}`,
                    timestamp: parseAdmTimestamp(file.name),
                    modifiedAt: file.modifiedAt ? new Date(file.modifiedAt).getTime() : 0,
                });
            }
        } catch (error) {
            console.warn(`[ADM] FTP list skipped ${dir}: ${error.message}`);
        }
    }

    candidates.sort((a, b) =>
        (b.timestamp || b.modifiedAt) - (a.timestamp || a.modifiedAt)
    );

    return candidates[0]?.path || null;
}

async function getLatestAdmLog() {
    const serviceId = process.env.NITRADO_SERVICE_ID;

    try {
        const files = await listAdmFiles(serviceId);
        global.lastNitradoApiOk = Date.now();
        global.lastNitradoApiErrorMessage = null;
        if (!files.length) throw new Error("No ADM files found");

        const newest = files[files.length - 1];

        const content = await downloadAdmFile(serviceId, newest.fullPath);

        return { source: `api:${newest.fullPath}`, content };
    } catch (err) {
        global.lastNitradoApiError = Date.now();
        global.lastNitradoApiErrorMessage = err.message;
        console.warn("[ADM] API failed, falling back to FTP:", err.message);
    }

    try {
        const client = new ftp.Client();
        await client.access({
            host: process.env.FTP_HOST,
            user: process.env.FTP_USER,
            password: process.env.FTP_PASS,
            secure: false
        });

        let remotePath = cachedFtpAdmPathExpires > Date.now()
            ? cachedFtpAdmPath
            : process.env.ADM_LOG_PATH;
        if (remotePath && remotePath === process.env.ADM_LOG_PATH) {
            try {
                await client.size(remotePath);
            } catch (error) {
                if (!warnedBadConfiguredPath) {
                    console.warn(`[ADM] Configured FTP ADM path unavailable: ${remotePath}`);
                    warnedBadConfiguredPath = true;
                }
                remotePath = null;
            }
        }

        if (!remotePath) {
            remotePath = await findNewestAdmFile(client);
        }

        if (!remotePath) {
            throw new Error("No ADM file found over FTP");
        }
        cachedFtpAdmPath = remotePath;
        cachedFtpAdmPathExpires = Date.now() + 60000;

        const tempFile = path.join(os.tmpdir(), `towl-adm-${process.pid}.log`);

        await client.downloadTo(tempFile, remotePath);

        const content = fs.readFileSync(tempFile, "utf8");
        fs.unlinkSync(tempFile);

        client.close();
        global.lastNitradoFtpOk = Date.now();

        return { source: `ftp:${remotePath}`, content };
    } catch (err) {
        console.error("[ADM] FTP also failed:", err.message);
        throw new Error("ADM log unavailable");
    }
}

module.exports = { getLatestAdmLog };
