import { json, error } from "@sveltejs/kit";
import type { APIServerRequest } from "$lib/server/types/api-server";
import { CanSeeHiddenMonitors, GetLoggedInSession } from "$lib/server/controllers/userController";
import db from "$lib/server/db/db";
import { GetMonitorsParsed } from "../../controllers/monitorsController";
import { ParseDayRange } from "../dayRange";
import { FormatMonitorValue, ResolveMonitorValueDisplay } from "$lib/clientTools";
import GC from "$lib/global-constants";

interface DayDetailRequest {
  tag: string;
}

interface MinuteData {
  timestamp: number;
  latency: number;
}

/**
 * Largest-Triangle-Three-Buckets (LTTB) downsampling algorithm
 * Reduces data points while preserving visual characteristics (peaks, valleys, trends)
 * https://skemman.is/bitstream/1946/15343/3/SS_MSthesis.pdf
 */
function lttbDownsample(data: MinuteData[], targetPoints: number): MinuteData[] {
  if (data.length <= targetPoints || targetPoints < 3) {
    return data;
  }

  const sampled: MinuteData[] = [];
  // Multiply before dividing: a fractional bucket size can round one bucket short.
  const bucketAt = (n: number) => Math.floor((n * (data.length - 2)) / (targetPoints - 2)) + 1;

  // Always keep first point
  sampled.push(data[0]);

  let prevSelectedIndex = 0;

  for (let i = 0; i < targetPoints - 2; i++) {
    // Calculate bucket boundaries
    const bucketStart = bucketAt(i);
    const bucketEnd = Math.min(bucketAt(i + 1), data.length - 1);

    // Calculate average point of next bucket (for triangle calculation)
    const nextBucketStart = bucketEnd;
    const nextBucketEnd = Math.min(bucketAt(i + 2), data.length);

    let avgX = 0;
    let avgY = 0;
    let avgCount = 0;

    for (let j = nextBucketStart; j < nextBucketEnd; j++) {
      avgX += data[j].timestamp;
      avgY += data[j].latency;
      avgCount++;
    }

    if (avgCount > 0) {
      avgX /= avgCount;
      avgY /= avgCount;
    } else {
      // Use last point if no next bucket
      avgX = data[data.length - 1].timestamp;
      avgY = data[data.length - 1].latency;
    }

    // Find point in current bucket that creates largest triangle
    const prevPoint = data[prevSelectedIndex];
    let maxArea = -1;
    let maxAreaIndex = bucketStart;

    for (let j = bucketStart; j < bucketEnd; j++) {
      const currentPoint = data[j];

      // Calculate triangle area using cross product
      // Area = 0.5 * |x1(y2-y3) + x2(y3-y1) + x3(y1-y2)|
      const area = Math.abs(
        (prevPoint.timestamp - avgX) * (currentPoint.latency - prevPoint.latency) -
          (prevPoint.timestamp - currentPoint.timestamp) * (avgY - prevPoint.latency),
      );

      if (area > maxArea) {
        maxArea = area;
        maxAreaIndex = j;
      }
    }

    sampled.push(data[maxAreaIndex]);
    prevSelectedIndex = maxAreaIndex;
  }

  // Always keep last point
  sampled.push(data[data.length - 1]);

  return sampled;
}

/**
 * POST /dashboard-apis/monitor-day-latency
 * Returns downsampled minute-by-minute latency data for a specific day
 */
export default async function post(req: APIServerRequest): Promise<Response> {
  const body = req.body as DayDetailRequest;

  if (!body.tag) {
    return error(400, { message: "tag is required" });
  }

  const { start: startOfDayTodayAtTz, end: nowAtTz } = ParseDayRange(req.body);

  const canSeeHidden = await CanSeeHiddenMonitors(await GetLoggedInSession(req.cookies));
  const monitors = await GetMonitorsParsed({
    tag: body.tag,
    status: GC.ACTIVE,
    is_hidden: canSeeHidden ? undefined : GC.NO,
  });
  if (!monitors || monitors.length === 0) {
    return error(404, { message: "Monitor not found" });
  }
  const monitor = monitors[0];

  // Get raw monitoring data for the day
  const rawData = await db.getMonitoringData(monitor.tag, startOfDayTodayAtTz, nowAtTz);
  let totalLatencySum = 0;
  let totalCount = 0;
  let maxLatency = 0;
  let minLatency = Infinity;

  // Filter to only points with valid latency and calculate stats
  const validData: MinuteData[] = [];
  for (const d of rawData) {
    const currentLatency = d.latency || 0;
    if (currentLatency > 0) {
      validData.push({
        timestamp: d.timestamp,
        latency: currentLatency,
      });
      totalLatencySum += currentLatency;
      totalCount++;
      if (currentLatency > maxLatency) {
        maxLatency = currentLatency;
      }
      if (currentLatency < minLatency) {
        minLatency = currentLatency;
      }
    }
  }

  // Handle case where no valid latency data exists
  if (minLatency === Infinity) {
    minLatency = 0;
  }

  // Downsample using LTTB algorithm - target ~100 points for smooth chart
  const targetPoints = Math.min(100, validData.length);
  const minuteData = lttbDownsample(validData, targetPoints);

  // console.log("Start", startOfDayTodayAtTz, "End", nowAtTz);
  // console.log(
  //   "Raw data points:",
  //   rawData.length,
  //   "Valid points:",
  //   validData.length,
  //   "Downsampled to:",
  //   minuteData.length,
  // );

  const display = ResolveMonitorValueDisplay(monitor.monitor_type, monitor.type_data);
  // By count, not by value: a stored 0 also means a failed check, so a day without readings shows nothing.
  const format = (value: number) => (totalCount > 0 ? FormatMonitorValue(value, display) : "");

  return json({
    minutes: minuteData,
    avgLatency: format(totalLatencySum / totalCount),
    maxLatency: format(maxLatency),
    minLatency: format(minLatency),
  });
}
