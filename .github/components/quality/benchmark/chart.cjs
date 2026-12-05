"use strict";

function plots(receipt) {
    if (receipt?.trials?.length !== 4 || !Array.isArray(receipt.verdict?.metrics)) return [];
    const valid = x => Number.isFinite(x) && x > 0 && x <= 1000000;
    return receipt.verdict.metrics.filter(metric => /^[a-z][a-z0-9_.-]{0,39}$/.test(metric?.name ?? "") &&
        valid(metric.limit) && Array.isArray(metric.ratios) && metric.ratios.length === 4 &&
        metric.ratios.every(valid)).slice(0, 4).map(metric => ({
        title: metric.name,
        threshold: Number(metric.limit.toPrecision(4)),
        ratios: metric.ratios.map(n => Number(n.toPrecision(4))),
        max: Math.max(2, Math.ceil(Math.max(metric.limit, ...metric.ratios) * 1.1)),
    }));
}

function imagePath({head,run,attempt}) {
    return head+"/"+run+"-"+attempt+"/comparison.svg";
}
function imageAddress(value,{repository,repositoryId,pr,head,run,attempt}) {
    if(typeof value!=="string"||value.length>512)return false;
    try{
        const url=new URL(value);
        const id=/^[1-9][0-9]{0,19}$/;
        if(![repositoryId,pr,run].every(v=>id.test(v||""))||!/^[-\w.]+\/[-\w.]+$/.test(repository||"")
            ||!/^[a-f0-9]{40}$/.test(head||""))return false;
        const prefix="/"+repository+"/"+head+"/"+run+"-";
        return url.protocol==="https:"&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash&&
            new RegExp("^r"+repositoryId+"-bench-pr-"+pr+"\\.[a-z0-9-]+\\.pages\\.dev$").test(url.hostname)&&
            url.pathname.startsWith(prefix)&&(attempt ? url.pathname==="/"+repository+"/"+imagePath({head,run,attempt}) :
                /^[1-9][0-9]{0,19}\/comparison\.svg$/.test(url.pathname.slice(prefix.length)));
    }catch{return false;}
}
function svg(receipt) {
    const charts = plots(receipt);
    if (!charts.length) return "";
    const width = 640, panel = 218;
    const parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + (panel * charts.length) + '" role="img">',
        "<title>Paired Roblox benchmark results</title>",
        '<rect width="100%" height="100%" fill="#151618"/>',
        '<g font-family="sans-serif" fill="white" color="white" font-size="14">',
        "<style>line{stroke:currentColor}</style>",
    ];
    for (const [index, chart] of charts.entries()) {
        const origin = 164, top = 62, span = origin - top;
        const y = n => Number((origin - n / chart.max * span).toFixed(2));
        parts.push('<g transform="translate(0 ' + index * panel + ')">',
            '<text x="32" y="26" font-weight="bold">' + chart.title + '</text>',
            '<text x="32" y="48">Candidate / baseline · smaller is faster</text>',
            '<line x1="52" y1="' + origin + '" x2="608" y2="' + origin + '" opacity=".4"/>',
            '<text x="32" y="' + (origin + 4) + '">0</text>',
            '<text x="24" y="' + (top + 5) + '" font-size="12">' + chart.max + '×</text>');
        for (const [i, ratio] of chart.ratios.entries()) {
            const x = 80 + 134 * i;
            parts.push('<rect x="' + x + '" y="' + y(ratio) + '" width="92" height="' + (origin - y(ratio)).toFixed(2) + '" fill="#2064be"/>',
                '<text x="' + (x + 46) + '" y="' + (y(ratio) - 5) + '" text-anchor="middle">' + ratio + '×</text>',
                '<text x="' + (x + 46) + '" y="186" text-anchor="middle">Pair ' + (i + 1) + '</text>');
        }
        parts.push('<line x1="52" y1="' + y(chart.threshold) + '" x2="608" y2="' + y(chart.threshold) +
            '" stroke-dasharray="6 5" opacity=".65"/>',
            '<text x="32" y="208">Dashed line: ' + chart.threshold + '× regression threshold</text>',
            '</g>');
    }
    return parts.concat("</g></svg>","").join("\n");
}

module.exports = {svg,imagePath,imageAddress};
