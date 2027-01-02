/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd._AutoDetectionDataCounter = 0;

wpd.AutoDetectionData = class {
    constructor() {
        // public
        this.imageWidth = 0;
        this.imageHeight = 0;
        this.fgColor = [0, 0, 255];
        this.bgColor = [255, 255, 255];
        this.mask = new Set();
        this.binaryData = new Set();
        this.colorDetectionMode = 'fg';
        this.colorDistance = 120;
        this.algorithm = null;
        this.name = wpd._AutoDetectionDataCounter++;
    }

    serialize() {
        // if there's no algo, or if the algo was never run (no algoData),
        // then just return null as there's no reason to save this data.
        if (this.algorithm == null) {
            return null;
        }
        let algoData = this.algorithm.serialize();
        if (algoData == null) {
            return null;
        }

        let compressedMask = wpd.rle.encode(Array.from(this.mask.values()).sort((a, b) => {
            return (a - b);
        }));

        return {
            fgColor: this.fgColor,
            bgColor: this.bgColor,
            mask: compressedMask,
            colorDetectionMode: this.colorDetectionMode,
            colorDistance: this.colorDistance,
            algorithm: algoData,
            name: this.name,
            imageWidth: this.imageWidth,
            imageHeight: this.imageHeight
        };
    }

    deserialize(jsonObj) {
        this.fgColor = jsonObj.fgColor;
        this.bgColor = jsonObj.bgColor;
        this.imageWidth = jsonObj.imageWidth;
        this.imageHeight = jsonObj.imageHeight;
        if (jsonObj.mask != null) {
            let uncompressedMaskData = wpd.rle.decode(jsonObj.mask);
            this.mask = new Set();
            for (let i of uncompressedMaskData) {
                this.mask.add(i);
            }
        }
        this.colorDetectionMode = jsonObj.colorDetectionMode;
        this.colorDistance = jsonObj.colorDistance;

        if (jsonObj.algorithm != null) {
            let algoType = jsonObj.algorithm.algoType;
            if (algoType === "AveragingWindowAlgo") {
                this.algorithm = new wpd.AveragingWindowAlgo();
            } else if (algoType === "AveragingWindowWithStepSizeAlgo") {
                this.algorithm = new wpd.AveragingWindowWithStepSizeAlgo();
            } else if (algoType === "BarExtractionAlgo") {
                this.algorithm = new wpd.BarExtractionAlgo();
            } else if (algoType === "BlobDetectorAlgo") {
                this.algorithm = new wpd.BlobDetectorAlgo();
            } else if (algoType === "XStepWithInterpolationAlgo") {
                this.algorithm = new wpd.XStepWithInterpolationAlgo();
            } else if (algoType === "CustomIndependents") {
                this.algorithm = new wpd.CustomIndependents();
            } else if (algoType === "TemplateMatcherAlgo") {
                this.algorithm = new wpd.TemplateMatcherAlgo();
            }
            this.algorithm.deserialize(jsonObj.algorithm);
        }

        this.name = jsonObj.name;
    }

    generateBinaryDataFromMask(imageData) {
        this.binaryData = new Set();
        let refColor = this.colorDetectionMode === 'fg' ? this.fgColor : this.bgColor;
        for (let imageIdx of this.mask) {
            let ir = imageData.data[imageIdx * 4];
            let ig = imageData.data[imageIdx * 4 + 1];
            let ib = imageData.data[imageIdx * 4 + 2];
            let ia = imageData.data[imageIdx * 4 + 3];
            if (ia === 0) {
                // for completely transparent part of the image, assume white
                ir = 255;
                ig = 255;
                ib = 255;
            }
            let dist = wpd.dist3d(ir, ig, ib, refColor[0], refColor[1], refColor[2]);
            if (this.colorDetectionMode === 'fg') {
                if (dist <= this.colorDistance) {
                    this.binaryData.add(imageIdx);
                }
            } else {
                if (dist >= this.colorDistance) {
                    this.binaryData.add(imageIdx);
                }
            }
        }
    }

    generateBinaryDataUsingFullImage(imageData) {
        this.binaryData = new Set();
        let refColor = this.colorDetectionMode === 'fg' ? this.fgColor : this.bgColor;
        for (let imageIdx = 0; imageIdx < imageData.data.length; imageIdx++) {
            let ir = imageData.data[imageIdx * 4];
            let ig = imageData.data[imageIdx * 4 + 1];
            let ib = imageData.data[imageIdx * 4 + 2];
            let ia = imageData.data[imageIdx * 4 + 3];
            if (ia === 0) {
                // for completely transparent part of the image, assume white
                ir = 255;
                ig = 255;
                ib = 255;
            }
            let dist = wpd.dist3d(ir, ig, ib, refColor[0], refColor[1], refColor[2]);
            if (this.colorDetectionMode === 'fg') {
                if (dist <= this.colorDistance) {
                    this.binaryData.add(imageIdx);
                }
            } else {
                if (dist >= this.colorDistance) {
                    this.binaryData.add(imageIdx);
                }
            }
        }
    }

    generateBinaryData(imageData) {
        if (this.mask == null || this.mask.size == 0) {
            this.generateBinaryDataUsingFullImage(imageData);
        } else {
            this.generateBinaryDataFromMask(imageData);
        }
    }

    setMask(mask) {
        this.mask = mask;
    }
};

wpd.GridDetectionData = class {
    constructor() {
        this.mask = {
            xmin: null,
            xmax: null,
            ymin: null,
            ymax: null,
            pixels: []
        };
        this.lineColor = [255, 255, 255];
        this.colorDistance = 10;
        this.gridData = null;
        this.gridMask = {
            xmin: null,
            xmax: null,
            ymin: null,
            ymax: null,
            pixels: new Set()
        };
        this.binaryData = new Set();
        this.imageWidth = 0;
        this.imageHeight = 0;
        this.backupImageData = null;
        this.gridBackgroundMode = true;
    }

    generateBinaryData(imageData) {
        this.binaryData = new Set();
        this.imageWidth = imageData.width;
        this.imageHeight = imageData.height;

        // use the full image if no grid mask is present
        if (this.gridMask.pixels == null || this.gridMask.pixels.size === 0) {
            this.gridMask.pixels = new Set();

            for (let yi = 0; yi < this.imageHeight; yi++) {
                for (let xi = 0; xi < this.imageWidth; xi++) {
                    let img_index = yi * this.imageWidth + xi;
                    let ir = imageData.data[img_index * 4];
                    let ig = imageData.data[img_index * 4 + 1];
                    let ib = imageData.data[img_index * 4 + 2];
                    let ia = imageData.data[img_index * 4 + 3];

                    if (ia === 0) {
                        // assume white color when image is transparent
                        ir = 255;
                        ig = 255;
                        ib = 255;
                    }

                    let dist = wpd.dist3d(this.lineColor[0], this.lineColor[1], this.lineColor[2],
                        ir, ig, ib);

                    if (this.gridBackgroundMode) {
                        if (dist > this.colorDistance) {
                            this.binaryData.add(img_index);
                            this.gridMask.pixels.add(img_index);
                        }
                    } else {
                        if (dist < this.colorDistance) {
                            this.binaryData.add(img_index);
                            this.gridMask.pixels.add(img_index);
                        }
                    }
                }
            }
            this.gridMask.xmin = 0;
            this.gridMask.xmax = this.imageWidth;
            this.gridMask.ymin = 0;
            this.gridMask.ymax = this.imageHeight;
            return;
        }

        for (let img_index of this.gridMask.pixels) {
            let ir = imageData.data[img_index * 4];
            let ig = imageData.data[img_index * 4 + 1];
            let ib = imageData.data[img_index * 4 + 2];
            let ia = imageData.data[img_index * 4 + 3];

            let dist =
                wpd.dist3d(this.lineColor[0], this.lineColor[1], this.lineColor[2], ir, ig, ib);

            if (this.gridBackgroundMode) {
                if (dist > this.colorDistance) {
                    this.binaryData.add(img_index);
                }
            } else {
                if (dist < this.colorDistance) {
                    this.binaryData.add(img_index);
                }
            }
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// calibration info
wpd.Calibration = class {

    constructor(dim) {
        this._dim = dim;
        this._px = [];
        this._py = [];
        this._dimensions = dim == null ? 2 : dim;
        this._dp = [];
        this._selections = [];

        // public:
        this.labels = [];
        this.labelPositions = [];
        this.maxPointCount = 0;
    }

    getCount() {
        return this._px.length;
    }

    getDimensions() {
        return this._dimensions;
    }

    addPoint(pxi, pyi, dxi, dyi, dzi) {
        let plen = this._px.length;
        let dlen = this._dp.length;
        this._px[plen] = pxi;
        this._py[plen] = pyi;
        this._dp[dlen] = dxi;
        this._dp[dlen + 1] = dyi;
        if (this._dimensions === 3) {
            this._dp[dlen + 2] = dzi;
        }
    }

    getPoint(index) {
        if (index < 0 || index >= this._px.length)
            return null;

        return {
            px: this._px[index],
            py: this._py[index],
            dx: this._dp[this._dimensions * index],
            dy: this._dp[this._dimensions * index + 1],
            dz: this._dimensions === 2 ? null : this._dp[this._dimensions * index + 2]
        };
    }

    changePointPx(index, npx, npy) {
        if (index < 0 || index >= this._px.length) {
            return;
        }
        this._px[index] = npx;
        this._py[index] = npy;
    }

    setDataAt(index, dxi, dyi, dzi) {
        if (index < 0 || index >= this._px.length)
            return;
        this._dp[this._dimensions * index] = dxi;
        this._dp[this._dimensions * index + 1] = dyi;
        if (this._dimensions === 3) {
            this._dp[this._dimensions * index + 2] = dzi;
        }
    }

    findNearestPoint(x, y, threshold) {
        threshold = (threshold == null) ? 50 : parseFloat(threshold);
        let minDist = 0;
        let minIndex = -1;

        for (let i = 0; i < this._px.length; i++) {
            let dist = Math.sqrt((x - this._px[i]) * (x - this._px[i]) +
                (y - this._py[i]) * (y - this._py[i]));
            if ((minIndex < 0 && dist <= threshold) || (minIndex >= 0 && dist < minDist)) {
                minIndex = i;
                minDist = dist;
            }
        }
        return minIndex;
    }

    selectPoint(index) {
        if (this._selections.indexOf(index) < 0) {
            this._selections.push(index);
        }
    }

    selectNearestPoint(x, y, threshold) {
        let minIndex = this.findNearestPoint(x, y, threshold);
        if (minIndex >= 0) {
            this.selectPoint(minIndex);
        }
    }

    getSelectedPoints() {
        return this._selections;
    }

    unselectAll() {
        this._selections = [];
    }

    isPointSelected(index) {
        return this._selections.indexOf(index) >= 0;
    }

    dump() {
        console.log(this._px);
        console.log(this._py);
        console.log(this._dp);
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.Color = class {
    constructor(r = 0, g = 0, b = 0, a = 255) {
        this._r = r;
        this._g = g;
        this._b = b;
        this._a = a;
    }

    toRGBString() {
        return `rgb(${this._r}, ${this._g}, ${this._b})`;
    }

    toRGBAString() {
        return `rgba(${this._r}, ${this._g}, ${this._b}, ${this._a})`;
    }

    serialize() {
        return [this._r, this._g, this._b, this._a];
    }

    getRGB() {
        return [this._r, this._g, this._b];
    }

    deserialize(data) {
        this._r = data[0];
        this._g = data[1];
        this._b = data[2];
        this._a = data[3];
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.ColorGroup = (function() {
    var CGroup = function(tolerance) {
        var totalPixelCount = 0,
            averageColor = {
                r: 0,
                g: 0,
                b: 0
            };

        tolerance = tolerance == null ? 100 : tolerance;

        this.getPixelCount = function() {
            return totalPixelCount;
        };

        this.getAverageColor = function() {
            return averageColor;
        };

        this.isColorInGroup = function(r, g, b) {
            if (totalPixelCount === 0) {
                return true;
            }

            var dist = (averageColor.r - r) * (averageColor.r - r) +
                (averageColor.g - g) * (averageColor.g - g) +
                (averageColor.b - b) * (averageColor.b - b);

            return (dist <= tolerance * tolerance);
        };

        this.addPixel = function(r, g, b) {
            averageColor.r = (averageColor.r * totalPixelCount + r) / (totalPixelCount + 1.0);
            averageColor.g = (averageColor.g * totalPixelCount + g) / (totalPixelCount + 1.0);
            averageColor.b = (averageColor.b * totalPixelCount + b) / (totalPixelCount + 1.0);
            totalPixelCount = totalPixelCount + 1;
        };
    };
    return CGroup;
})();

wpd.colorAnalyzer = (function() {
    function getTopColors(imageData) {

        var colorGroupColl = [], // collection of color groups
            pixi, r, g, b, a, groupi, groupMatched, rtnVal = [],
            avColor, tolerance = 120;

        colorGroupColl[0] = new wpd.ColorGroup(tolerance); // initial group

        for (pixi = 0; pixi < imageData.data.length; pixi += 4) {
            r = imageData.data[pixi];
            g = imageData.data[pixi + 1];
            b = imageData.data[pixi + 2];
            a = imageData.data[pixi + 3];
            if (a === 0) {
                r = 255;
                g = 255;
                b = 255;
            }

            groupMatched = false;

            for (groupi = 0; groupi < colorGroupColl.length; groupi++) {
                if (colorGroupColl[groupi].isColorInGroup(r, g, b)) {
                    colorGroupColl[groupi].addPixel(r, g, b);
                    groupMatched = true;
                    break;
                }
            }

            if (!groupMatched) {
                colorGroupColl[colorGroupColl.length] = new wpd.ColorGroup(tolerance);
                colorGroupColl[colorGroupColl.length - 1].addPixel(r, g, b);
            }
        }

        // sort groups
        colorGroupColl.sort(function(a, b) {
            if (a.getPixelCount() > b.getPixelCount()) {
                return -1;
            } else if (a.getPixelCount() < b.getPixelCount()) {
                return 1;
            }
            return 0;
        });

        for (groupi = 0; groupi < colorGroupColl.length; groupi++) {

            avColor = colorGroupColl[groupi].getAverageColor();

            rtnVal[groupi] = {
                r: parseInt(avColor.r, 10),
                g: parseInt(avColor.g, 10),
                b: parseInt(avColor.b, 10),
                pixels: colorGroupColl[groupi].getPixelCount(),
                percentage: 100.0 * colorGroupColl[groupi].getPixelCount() / (0.25 * imageData.data.length)
            };
        }

        return rtnVal;
    }

    return {
        getTopColors: getTopColors
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.ConnectedPoints = class {
    constructor(connectivity) {
        this._connections = [];
        this._selectedConnectionIndex = -1;
        this._selectedPointIndex = -1;
        this._connectivity = connectivity;

        if (wpd.appData.isMultipage()) {
            this.page = 1;
        }
    }

    addConnection(plist) {
        this._connections.push(plist);
    }

    clearAll() {
        this._connections = [];
    }

    getConnectionAt(index) {
        if (index < this._connections.length) {
            return this._connections[index];
        }
    }

    replaceConnectionAt(index, plist) {
        if (index < this._connections.length) {
            this._connections[index] = plist;
        }
    }

    deleteConnectionAt(index) {
        if (index < this._connections.length) {
            this._connections.splice(index, 1);
        }
    }

    connectionCount() {
        return this._connections.length;
    }

    findNearestPointAndConnection(x, y) {
        var minConnIndex = -1,
            minPointIndex = -1,
            minDist, dist, ci, pi;

        for (ci = 0; ci < this._connections.length; ci++) {
            for (pi = 0; pi < this._connections[ci].length; pi += 2) {
                dist = (this._connections[ci][pi] - x) * (this._connections[ci][pi] - x) +
                    (this._connections[ci][pi + 1] - y) * (this._connections[ci][pi + 1] - y);
                if (minPointIndex === -1 || dist < minDist) {
                    minConnIndex = ci;
                    minPointIndex = pi / 2;
                    minDist = dist;
                }
            }
        }

        return {
            connectionIndex: minConnIndex,
            pointIndex: minPointIndex
        };
    }

    selectNearestPoint(x, y) {
        var nearestPt = this.findNearestPointAndConnection(x, y);
        if (nearestPt.connectionIndex >= 0) {
            this._selectedConnectionIndex = nearestPt.connectionIndex;
            this._selectedPointIndex = nearestPt.pointIndex;
        }
    }

    deleteNearestConnection(x, y) {
        var nearestPt = this.findNearestPointAndConnection(x, y);
        if (nearestPt.connectionIndex >= 0) {
            this.deleteConnectionAt(nearestPt.connectionIndex);
        }
    }

    isPointSelected(connectionIndex, pointIndex) {
        if (this._selectedPointIndex === pointIndex &&
            this._selectedConnectionIndex === connectionIndex) {
            return true;
        }
        return false;
    }

    getSelectedConnectionAndPoint() {
        return {
            connectionIndex: this._selectedConnectionIndex,
            pointIndex: this._selectedPointIndex
        };
    }

    unselectConnectionAndPoint() {
        this._selectedConnectionIndex = -1;
        this._selectedPointIndex = -1;
    }

    setPointAt(connectionIndex, pointIndex, x, y) {
        this._connections[connectionIndex][pointIndex * 2] = x;
        this._connections[connectionIndex][pointIndex * 2 + 1] = y;
    }

    getPointAt(connectionIndex, pointIndex) {
        return {
            x: this._connections[connectionIndex][pointIndex * 2],
            y: this._connections[connectionIndex][pointIndex * 2 + 1]
        };
    }
};

wpd.DistanceMeasurement = class extends wpd.ConnectedPoints {
    constructor() {
        super(2);
    }

    getDistance(index) {
        if (index < this._connections.length && this._connectivity === 2) {
            var dist = Math.sqrt((this._connections[index][0] - this._connections[index][2]) *
                (this._connections[index][0] - this._connections[index][2]) +
                (this._connections[index][1] - this._connections[index][3]) *
                (this._connections[index][1] - this._connections[index][3]));
            return dist; // this is in pixels!
        }
    }
};

wpd.AngleMeasurement = class extends wpd.ConnectedPoints {
    constructor() {
        super(3);
    }

    getAngle(index) {
        if (index < this._connections.length && this._connectivity === 3) {

            var ang1 = wpd.taninverse(-(this._connections[index][5] - this._connections[index][3]),
                    this._connections[index][4] - this._connections[index][2]),
                ang2 = wpd.taninverse(-(this._connections[index][1] - this._connections[index][3]),
                    this._connections[index][0] - this._connections[index][2]),
                ang = ang1 - ang2;

            ang = 180.0 * ang / Math.PI;
            ang = ang < 0 ? ang + 360 : ang;
            return ang;
        }
    }
};

wpd.AreaMeasurement = class extends wpd.ConnectedPoints {
    constructor() {
        super(-1); // connectivity can vary here depending on number of points in the polygon
    }

    getArea(index) {
        // return pixel area of polygons
        if (index < this._connections.length) {
            if (this._connections[index].length >= 4) {
                let totalArea = 0.0;
                for (let pi = 0; pi < this._connections[index].length; pi += 2) {

                    let px1 = this._connections[index][pi];
                    let py1 = this._connections[index][pi + 1];

                    let px2 = 0.0;
                    let py2 = 0.0;
                    if (pi <= this._connections[index].length - 4) {
                        px2 = this._connections[index][pi + 2];
                        py2 = this._connections[index][pi + 3];
                    } else {
                        px2 = this._connections[index][0];
                        py2 = this._connections[index][1];
                    }
                    totalArea += (px1 * py2 - px2 * py1);
                }
                totalArea /= 2.0;
                return totalArea;
            }
        }
        return 0;
    }

    getPerimeter(index) {
        if (index < this._connections.length) {
            let totalDist = 0.0;
            let px_prev = 0.0;
            let py_prev = 0.0;
            for (let pi = 0; pi < this._connections[index].length; pi += 2) {
                let px = this._connections[index][pi];
                let py = this._connections[index][pi + 1];
                if (pi >= 2) {
                    totalDist += Math.sqrt((px - px_prev) * (px - px_prev) +
                        (py - py_prev) * (py - py_prev));
                }
                // include the connection between the last and first point in the set (only when >=
                // 2 sides in the polygon):
                if (pi == this._connections[index].length - 2 && pi >= 4) {
                    let px0 = this._connections[index][0];
                    let py0 = this._connections[index][1];
                    totalDist += Math.sqrt((px - px0) * (px - px0) + (py - py0) * (py - py0));
                }
                px_prev = px;
                py_prev = py;
            }
            return totalDist;
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.plotDataProvider = (function() {
    let _ds = null;

    function setDataSource(ds) {
        _ds = ds;
    }

    function getData() {
        var axes = wpd.appData.getPlotData().getAxesForDataset(_ds);

        if (axes instanceof wpd.BarAxes) {
            return getBarAxesData(_ds, axes);
        } else {
            return getGeneralAxesData(_ds, axes);
        }
    }

    // A bar's stored label, or null if it has none. Point metadata is an
    // object ({label: ...}); older in-memory data may use the array form.
    function barLabel(metadata) {
        if (metadata == null) {
            return null;
        }
        const label = Array.isArray(metadata) ? metadata[0] : metadata.label;
        return (label != null && label !== '') ? label : null;
    }

    function getBarAxesData(dataSeries, axes) {
        const fieldDateFormat = [],
            rawData = [],
            isFieldSortable = [false, true],
            hasMetadata = dataSeries.hasMetadata();

        let fields = ['Label', 'Value'],
            // remove label from metadata
            metaKeys = dataSeries.getMetadataKeys().filter(key => key !== 'label');

        const hasOverrides = metaKeys.indexOf('overrides') > -1;

        if (hasOverrides) {
            // remove label and overrides key
            metaKeys = metaKeys.filter(key => key !== 'overrides');
        }

        const hasPointGroups = dataSeries.hasPointGroups();
        const pointGroupNames = dataSeries.getPointGroups();

        for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
            const dataPt = dataSeries.getPixel(rowi);
            const transformedDataPt = axes.pixelToData(dataPt.x, dataPt.y);

            let tupleIdx;
            let groupIdx;
            if (hasPointGroups) {
                tupleIdx = dataSeries.getTupleIndex(rowi);
                groupIdx = dataSeries.getPointGroupIndexInTuple(tupleIdx, rowi);
            }

            rawData[rowi] = [];

            let lab = "Bar" + rowi;

            const ownLabel = barLabel(dataPt.metadata);
            if (ownLabel != null) {
                lab = ownLabel;
            } else if (hasPointGroups) {
                // for point groups, label each tuple as the bar in the primary group
                // if there isn't a label stored in the metadata
                if (tupleIdx > -1 && groupIdx > -1) {
                    const primaryPt = dataSeries.getPixel(dataSeries.getTuple(tupleIdx)[0]);
                    const primaryLabel = barLabel(primaryPt.metadata);
                    lab = primaryLabel != null ? primaryLabel : "Bar" + tupleIdx;
                }
            }
            rawData[rowi].push(lab);
            // transformed value
            rawData[rowi].push(transformedDataPt[0]);

            // point groups
            if (hasPointGroups) {
                let groupName = pointGroupNames[groupIdx];
                if (!groupName) {
                    if (groupIdx === -1) {
                        // not in a group
                        groupName = "";
                    } else if (groupIdx === 0) {
                        // unnamed primary group
                        groupName = wpd.gettext("point-group-primary-group");
                    } else {
                        // unnamed non-primary group
                        groupName = `${wpd.gettext("point-group-group")} ${groupIdx}`
                    }
                }
                rawData[rowi].push(tupleIdx);
                rawData[rowi].push(groupName);
            }

            // other metadata
            for (let metadi = 0; metadi < metaKeys.length; metadi++) {
                const key = metaKeys[metadi];
                let ptmetadata = null;
                if (dataPt.metadata != null && dataPt.metadata[key] != null) {
                    ptmetadata = dataPt.metadata[key];
                }
                rawData[rowi].push(ptmetadata);
            }

            // overrides
            if (hasOverrides) {
                const field = 'y';
                let ptoverride = null;
                if (
                    dataPt.metadata != null &&
                    dataPt.metadata.overrides != null &&
                    dataPt.metadata.overrides[field] != null
                ) {
                    ptoverride = dataPt.metadata.overrides[field];
                }
                rawData[rowi].push(ptoverride);
            }
        }

        if (hasPointGroups) {
            // add tuples and groups to fields
            fields = fields.concat("Tuple", "Group");
            isFieldSortable.push(true, true);
        }

        if (metaKeys.length) {
            // add metadata keys to fields
            fields = fields.concat(metaKeys.map(key => {
                isFieldSortable.push(true);
                return wpd.utils.toSentenceCase(key);
            }));
        }

        if (hasOverrides) {
            // add override field labels to fields
            fields = fields.concat(['Value-Override']);

            isFieldSortable.push(true);
        }

        return {
            fields: fields,
            fieldDateFormat: fieldDateFormat,
            rawData: rawData,
            allowConnectivity: false,
            connectivityFieldIndices: [],
            isFieldSortable: isFieldSortable
        };
    }

    function getGeneralAxesData(dataSeries, axes) {
        // 2D XY, Polar, Ternary, Image, Map
        const rawData = [],
            isFieldSortable = [],
            hasMetadata = dataSeries.hasMetadata();

        let fields = axes.getAxesLabels(),
            fieldDateFormat = [],
            connectivityFieldIndices = [],
            metaKeys = dataSeries.getMetadataKeys(),
            metaKeyCount = hasMetadata === true ? metaKeys.length : 0;

        const hasOverrides = metaKeys.indexOf('overrides') > -1;

        if (hasOverrides) {
            // remove overrides key
            metaKeys = metaKeys.filter(key => key !== 'overrides');
            metaKeyCount -= 1;
        }

        const hasPointGroups = dataSeries.hasPointGroups();
        const pointGroupNames = dataSeries.getPointGroups();

        // data points
        for (let rowi = 0; rowi < dataSeries.getCount(); rowi++) {
            const pt = dataSeries.getPixel(rowi);
            const ptData = axes.pixelToData(pt.x, pt.y);
            rawData[rowi] = [];

            // transformed coordinates
            for (let coli = 0; coli < ptData.length; coli++) {
                rawData[rowi].push(ptData[coli]);
            }

            // point groups
            if (hasPointGroups) {
                const tuplei = dataSeries.getTupleIndex(rowi)
                const groupi = dataSeries.getPointGroupIndexInTuple(tuplei, rowi);
                let groupName = pointGroupNames[groupi];
                if (!groupName) {
                    if (groupi === -1) {
                        // not in a group
                        groupName = "";
                    } else if (groupi === 0) {
                        // unnamed primary group
                        groupName = wpd.gettext("point-group-primary-group");
                    } else {
                        // unnamed non-primary group
                        groupName = `${wpd.gettext("point-group-group")} ${groupi}`
                    }
                }
                rawData[rowi].push(tuplei);
                rawData[rowi].push(groupName);
            }

            // metadata
            for (let metadi = 0; metadi < metaKeyCount; metadi++) {
                const key = metaKeys[metadi];
                let ptmetadata = null;
                if (pt.metadata != null && pt.metadata[key] != null) {
                    ptmetadata = pt.metadata[key];
                }
                rawData[rowi].push(ptmetadata);
            }

            // overrides
            if (hasOverrides) {
                for (let fieldi = 0; fieldi < fields.length; fieldi++) {
                    const field = fields[fieldi].toLowerCase();
                    let ptoverride = null;
                    if (
                        pt.metadata != null &&
                        pt.metadata.overrides != null &&
                        pt.metadata.overrides[field] != null
                    ) {
                        ptoverride = pt.metadata.overrides[field];
                    }
                    rawData[rowi].push(ptoverride);
                }
            }
        }

        // field labels
        if (hasPointGroups) {
            fields = fields.concat("Tuple", "Group");
            isFieldSortable.push(true, true);
        }
        if (hasMetadata) {
            fields = fields.concat(metaKeys.map(key => {
                return wpd.utils.toSentenceCase(key);
            }));

            if (hasOverrides) {
                // add override field labels to fields
                fields = fields.concat(axes.getAxesLabels().map(field => {
                    return wpd.utils.toSentenceCase(field) + '-Override';
                }));
            }
        }

        for (let coli = 0; coli < fields.length; coli++) {
            if (coli < axes.getDimensions()) {
                connectivityFieldIndices[coli] = coli;
                if (axes.isDate != null && axes.isDate(coli)) {
                    fieldDateFormat[coli] = axes.getInitialDateFormat(coli);
                }
            }

            isFieldSortable[coli] = true; // all fields are sortable
        }

        return {
            fields: fields,
            fieldDateFormat: fieldDateFormat,
            rawData: rawData,
            allowConnectivity: true,
            connectivityFieldIndices: connectivityFieldIndices,
            isFieldSortable: isFieldSortable
        };
    }

    return {
        setDataSource: setDataSource,
        getData: getData
    };
})();

wpd.measurementDataProvider = (function() {
    let _ms = null;

    function setDataSource(ms) {
        _ms = ms;
    }

    function getData() {
        var fields = [],
            fieldDateFormat = [],
            rawData = [],
            isFieldSortable = [],
            plotData = wpd.appData.getPlotData(),
            axes = plotData.getAxesForMeasurement(_ms),
            isMap = axes != null && (axes instanceof wpd.MapAxes),
            conni;

        if (_ms instanceof wpd.DistanceMeasurement) {
            for (conni = 0; conni < _ms.connectionCount(); conni++) {
                rawData[conni] = [];
                rawData[conni][0] = 'Dist' + conni;
                if (isMap) {
                    rawData[conni][1] = axes.pixelToDataDistance(_ms.getDistance(conni));
                } else {
                    rawData[conni][1] = _ms.getDistance(conni);
                }
            }

            fields = ['Label', 'Distance'];
            isFieldSortable = [false, true];

        } else if (_ms instanceof wpd.AngleMeasurement) {

            for (conni = 0; conni < _ms.connectionCount(); conni++) {
                rawData[conni] = [];
                rawData[conni][0] = 'Theta' + conni;
                rawData[conni][1] = _ms.getAngle(conni);
            }

            fields = ['Label', 'Angle'];
            isFieldSortable = [false, true];

        } else if (_ms instanceof wpd.AreaMeasurement) {

            for (conni = 0; conni < _ms.connectionCount(); conni++) {
                rawData[conni] = [];
                rawData[conni][0] = 'Poly' + conni;
                if (isMap) {
                    rawData[conni][1] = axes.pixelToDataArea(_ms.getArea(conni));
                    rawData[conni][2] = axes.pixelToDataDistance(_ms.getPerimeter(conni));
                } else {
                    rawData[conni][1] = _ms.getArea(conni);
                    rawData[conni][2] = _ms.getPerimeter(conni);
                }
            }

            fields = ['Label', 'Area', 'Perimeter'];
            isFieldSortable = [false, true, true];
        }

        return {
            fields: fields,
            fieldDateFormat: fieldDateFormat,
            rawData: rawData,
            allowConnectivity: false,
            connectivityFieldIndices: [],
            isFieldSortable: isFieldSortable
        };
    }

    return {
        getData: getData,
        setDataSource: setDataSource
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Data from a series
wpd.Dataset = class {
    constructor(dim) {
        this._dim = dim;
        this._dataPoints = [];
        this._connections = [];
        this._selections = [];
        this._pixelMetadataCount = 0;
        this._pixelMetadataKeys = [];
        this._metadata = {};
        this._groupNames = []; // point group names
        // _tuples is an array of arrays
        // each inner array contains pixel indexes, indexed by group indexes
        this._tuples = [];

        // public:
        this.name = 'Default Dataset';
        this.variableNames = ['x', 'y'];
        this.colorRGB = new wpd.Color(200, 0, 0);
    }

    hasMetadata() {
        return this._pixelMetadataCount > 0;
    }

    setMetadataKeys(metakeys) {
        this._pixelMetadataKeys = metakeys;
    }

    getMetadataKeys() {
        return this._pixelMetadataKeys;
    }

    addPixel(pxi, pyi, mdata) {
        let dlen = this._dataPoints.length;
        this._dataPoints[dlen] = {
            x: pxi,
            y: pyi,
            metadata: mdata
        };
        if (mdata != null) {
            this._pixelMetadataCount++;
        }
        return dlen;
    }

    getPixel(index) {
        return this._dataPoints[index];
    }

    getAllPixels() {
        return this._dataPoints;
    }

    setPixelAt(index, pxi, pyi) {
        if (index < this._dataPoints.length) {
            this._dataPoints[index].x = pxi;
            this._dataPoints[index].y = pyi;
        }
    }

    setMetadataAt(index, mdata) {
        if (index < this._dataPoints.length) {
            if (mdata != null) {
                if (this._dataPoints[index].metadata == null) {
                    this._pixelMetadataCount++;
                }
            } else {
                if (this._dataPoints[index].metadata != null) {
                    this._pixelMetadataCount--;
                }
            }
            this._dataPoints[index].metadata = mdata;
        }
    }

    insertPixel(index, pxi, pyi, mdata) {
        this._dataPoints.splice(index, 0, {
            x: pxi,
            y: pyi,
            metadata: mdata
        });
        if (mdata != null) {
            this._pixelMetadataCount++;
        }
    }

    removePixelAtIndex(index) {
        if (index < this._dataPoints.length) {
            if (this._dataPoints[index].metadata != null) {
                this._pixelMetadataCount--;
            }
            this._dataPoints.splice(index, 1);
        }
    }

    removeLastPixel() {
        let pIndex = this._dataPoints.length - 1;
        this.removePixelAtIndex(pIndex);
        return pIndex;
    }

    findNearestPixel(x, y, threshold) {
        threshold = (threshold == null) ? 50 : parseFloat(threshold);
        let minDist = 0,
            minIndex = -1;
        for (let i = 0; i < this._dataPoints.length; i++) {
            let dist = Math.sqrt((x - this._dataPoints[i].x) * (x - this._dataPoints[i].x) +
                (y - this._dataPoints[i].y) * (y - this._dataPoints[i].y));
            if ((minIndex < 0 && dist <= threshold) || (minIndex >= 0 && dist < minDist)) {
                minIndex = i;
                minDist = dist;
            }
        }
        return minIndex;
    }

    removeNearestPixel(x, y, threshold) {
        let minIndex = this.findNearestPixel(x, y, threshold);
        if (minIndex >= 0) {
            this.removePixelAtIndex(minIndex);
        }
        return minIndex;
    }

    clearAll() {
        this._dataPoints = [];
        this._pixelMetadataCount = 0;
        this._pixelMetadataKeys = [];
        this._metadata = {};
        this._groupNames = [];
        this._tuples = [];
    }

    getCount() {
        return this._dataPoints.length;
    }

    selectPixel(index) {
        if (this._selections.indexOf(index) >= 0) {
            return;
        }
        this._selections.push(index);
    }

    selectPixels(indexes) {
        for (let i = 0; i < indexes.length; i++) {
            this.selectPixel(indexes[i]);
        }
    }

    unselectAll() {
        this._selections = [];
    }

    selectPixelsInRectangle(p1, p2) {
        // define tester functions for each quadrant
        const tester = {
            ne: function(x, y) {
                return x >= p1.x && x <= p2.x && y >= p1.y && y <= p2.y;
            },
            se: function(x, y) {
                return x >= p1.x && x <= p2.x && y <= p1.y && y >= p2.y;
            },
            sw: function(x, y) {
                return x <= p1.x && x >= p2.x && y <= p1.y && y >= p2.y;
            },
            nw: function(x, y) {
                return x <= p1.x && x >= p2.x && y >= p1.y && y <= p2.y;
            }
        };

        // determine directional relationship between p1 and p2
        const xDirection = (p1.x - p2.x) > 0 ? -1 : 1;
        const yDirection = (p1.y - p2.y) > 0 ? 1 : -1;

        // pick tester function based on relationship between p1 and p2
        let direction = null;
        if (yDirection > 0) { // south
            if (xDirection > 0) { // east
                direction = 'se';
            } else { // west
                direction = 'sw';
            }
        } else { // north
            if (xDirection > 0) { // east
                direction = 'ne';
            } else { // west
                direction = 'nw';
            }
        }

        // go through each data point and test if coordinates are inside rectangle
        // defined by p1 and p2
        for (let index = 0; index < this._dataPoints.length; index++) {
            if (tester[direction](this._dataPoints[index].x, this._dataPoints[index].y)) {
                this.selectPixel(index);
            }
        }
    }

    selectNearestPixel(x, y, threshold) {
        let minIndex = this.findNearestPixel(x, y, threshold);
        if (minIndex >= 0) {
            this.selectPixel(minIndex);
        }
        return minIndex;
    }

    selectNextPixel() {
        for (let i = 0; i < this._selections.length; i++) {
            this._selections[i] = (this._selections[i] + 1) % this._dataPoints.length;
        }
    }

    selectPreviousPixel() {
        for (let i = 0; i < this._selections.length; i++) {
            let newIndex = this._selections[i];
            if (newIndex === 0) {
                newIndex = this._dataPoints.length - 1;
            } else {
                newIndex = newIndex - 1;
            }
            this._selections[i] = newIndex;
        }
    }

    getSelectedPixels() {
        return this._selections;
    }

    getPointGroups() {
        return this._groupNames;
    }

    setPointGroups(pointGroups) {
        this._groupNames = pointGroups;
    }

    hasPointGroups() {
        return this._groupNames.length > 0;
    }

    getPointGroupsCount() {
        return this._groupNames.length;
    }

    getPointGroupIndexInTuple(tupleIndex, pixelIndex) {
        if (this._tuples[tupleIndex]) {
            return this._tuples[tupleIndex].indexOf(pixelIndex);
        }
        return -1;
    }

    getPixelIndexesInGroup(groupIndex) {
        if (groupIndex < this._groupNames.length) {
            return this._tuples.map(tuple => tuple[groupIndex]);
        }
        return [];
    }

    removePointGroupFromTuples(groupIndex) {
        if (groupIndex < this._groupNames.length) {
            this._tuples.forEach(tuple => {
                tuple.splice(groupIndex, 1);
            });
        }
    }

    addTuple(pixelIndex) {
        if (!this._tuples.some(tuple => tuple[0] === pixelIndex)) {
            // create a new array of nulls
            const tuple = Array(this._groupNames.length).fill(null);
            tuple[0] = pixelIndex;
            this._tuples.push(tuple);

            // return last index
            return this._tuples.length - 1;
        }

        return null;
    }

    addEmptyTupleAt(tupleIndex) {
        // create an "empty" tuple if it doesn't already exist
        // "empty" here means filled with nulls
        if (!this._tuples[tupleIndex]) {
            this._tuples[tupleIndex] = Array(this._groupNames.length).fill(null);
        }
    }

    addToTupleAt(tupleIndex, groupIndex, pixelIndex) {
        if (!this._tuples[tupleIndex].includes(pixelIndex)) {
            this._tuples[tupleIndex][groupIndex] = pixelIndex;
        }
    }

    removeTuple(tupleIndex) {
        if (tupleIndex < this._tuples.length) {
            this._tuples.splice(tupleIndex, 1);
        }
    }

    removeFromTupleAt(tupleIndex, pixelIndex) {
        const groupIndex = this._tuples[tupleIndex].indexOf(pixelIndex);

        if (groupIndex > -1) {
            // set group to null for the tuple
            this._tuples[tupleIndex][groupIndex] = null;
        }
    }

    getTupleIndex(pixelIndex) {
        return this._tuples.findIndex(tuple => tuple.includes(pixelIndex));
    }

    getTuple(tupleIndex) {
        return this._tuples[tupleIndex];
    }

    getTupleCount() {
        return this._tuples.length;
    }

    getAllTuples() {
        return this._tuples;
    }

    isTupleEmpty(tupleIndex) {
        return this._tuples[tupleIndex].every(groupIndex => groupIndex === null);
    }

    refreshTuplesAfterGroupAdd(count) {
        this._tuples.forEach(tuple => tuple.push(...Array(count).fill(null)));
    }

    refreshTuplesAfterPixelRemoval(removedPixelIndex) {
        for (let tupleIndex = 0; tupleIndex < this._tuples.length; tupleIndex++) {
            const tuple = this._tuples[tupleIndex];

            for (let groupIndex = 0; groupIndex < tuple.length; groupIndex++) {
                if (tuple[groupIndex] !== null) {
                    if (tuple[groupIndex] === removedPixelIndex) {
                        // set to null
                        tuple[groupIndex] = null;
                    } else if (tuple[groupIndex] > removedPixelIndex) {
                        // decrement any index greater than the removed index
                        tuple[groupIndex]--;
                    }
                }
            }
        }
    }

    getMetadata() {
        // deep clone
        return JSON.parse(JSON.stringify(this._metadata));
    }

    setMetadata(obj) {
        // deep clone
        this._metadata = JSON.parse(JSON.stringify(obj));
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

/* Parse dates and convert back and forth to Julian days */
var wpd = wpd || {};

wpd.dateConverter = (function() {
    function parse(input) {
        if (input == null) {
            return null;
        }

        if (typeof input === "string") {
            if (input.indexOf('/') < 0 && input.indexOf(':') < 0) {
                return null;
            }
        }

        return toJD(input);
    }

    function toJD(dateString) {
        dateString = dateString.toString();
        var dateParts = dateString.split(/[/ :]/),
            hasDatePart = dateString.indexOf('/') >= 0,
            year,
            month, date, hour, min, sec, msec, timeIdxOffset, today, tempDate, rtnValue;

        if (dateParts.length <= 0 || dateParts.length > 6) {
            return null;
        }

        if (hasDatePart) {
            year = parseInt(dateParts[0], 10);
            month = parseInt(dateParts[1] === undefined ? 0 : dateParts[1], 10);
            date = parseInt(dateParts[2] === undefined ? 1 : dateParts[2], 10);
            timeIdxOffset = 3;
        } else {
            today = new Date();
            year = today.getFullYear();
            month = today.getMonth() + 1;
            date = today.getDate();
            timeIdxOffset = 0;
        }
        hour = parseInt(dateParts[timeIdxOffset] === undefined ? 0 : dateParts[timeIdxOffset], 10);
        min = parseInt(
            dateParts[timeIdxOffset + 1] === undefined ? 0 : dateParts[timeIdxOffset + 1], 10);

        let hasSec = (dateParts[timeIdxOffset + 2] != undefined);
        if (hasSec) {
            let fval = parseFloat(dateParts[timeIdxOffset + 2]);
            sec = parseInt(fval, 10);
            if (fval - sec >= 0.001 && dateParts[timeIdxOffset + 2].indexOf('.') >= 0) {
                msec = parseInt(parseFloat('.' + dateParts[timeIdxOffset + 2].split(".")[1]) * 1000, 10);
            } else {
                msec = 0;
            }
        } else {
            sec = 0;
            msec = 0;
        }

        if (isNaN(year) || isNaN(month) || isNaN(date) || isNaN(hour) || isNaN(min) || isNaN(sec)) {
            return null;
        }

        if (month > 12 || month < 1) {
            return null;
        }

        if (date > 31 || date < 1) {
            return null;
        }

        if (hour > 23 || hour < 0) {
            return null;
        }

        if (min > 59 || min < 0) {
            return null;
        }

        if (sec > 59 || sec < 0) {
            return null;
        }

        if (msec > 1000 || msec < 0) {
            return null;
        }

        // Set year, month and day in one call, starting from a fixed date.
        // Setting them one at a time on today's date rolls over whenever
        // today's day-of-month doesn't exist in the target month (e.g. on
        // the 31st, setting February gives March 3rd). Date.UTC() is avoided
        // because it maps years 0-99 to 1900-1999.
        tempDate = new Date(0);
        tempDate.setUTCFullYear(year, month - 1, date);
        tempDate.setUTCHours(hour, min, sec, msec);
        if (tempDate.getUTCMonth() !== month - 1) {
            // day doesn't exist in this month (e.g. 2021/02/30)
            return null;
        }
        rtnValue = parseFloat(tempDate.getTime());
        if (!isNaN(rtnValue)) {
            return rtnValue;
        }
        return null;
    }

    function formatDateNumber(dateNumber, formatString) {
        // round to smallest time unit
        var coeff = 1;

        if (formatString.indexOf('frac') >= 0)
            coeff = 1.0;
        else if (formatString.indexOf('s') >= 0)
            coeff = 1000;
        else if (formatString.indexOf('i') >= 0)
            coeff = 1000 * 60;
        else if (formatString.indexOf('h') >= 0)
            coeff = 1000 * 60 * 60;
        else if (formatString.indexOf('d') >= 0)
            coeff = 1000 * 60 * 60 * 24;
        else if (formatString.indexOf('m') >= 0)
            coeff = 1.0;
        else if (formatString.indexOf('y') >= 0)
            coeff = 1.0;

        return formatDate(new Date(Math.round(new Date(dateNumber).getTime() / coeff) * coeff),
            formatString);
    }

    function formatDate(dateObject, formatString) {

        var longMonths = [],
            shortMonths = [],
            tmpDate = new Date('1/1/2021');

        for (var i = 0; i < 12; i++) {
            tmpDate.setUTCMonth(i);
            longMonths.push(tmpDate.toLocaleString(undefined, {
                month: "long"
            }));
            shortMonths.push(tmpDate.toLocaleString(undefined, {
                month: "short"
            }));
        }

        var outputString = formatString;

        outputString = outputString.replace("YYYY", "yyyy");
        outputString = outputString.replace("YY", "yy");
        outputString = outputString.replace("MMMM", "mmmm");
        outputString = outputString.replace("MMM", "mmm");
        outputString = outputString.replace("MM", "mm");
        outputString = outputString.replace("DD", "dd");
        outputString = outputString.replace("HH", "hh");
        outputString = outputString.replace("II", "ii");
        outputString = outputString.replace("SS", "ss");
        outputString = outputString.replace(".FRAC", ".frac");

        outputString = outputString.replace("yyyy", dateObject.getUTCFullYear());

        var twoDigitYear = dateObject.getUTCFullYear() % 100;
        twoDigitYear = twoDigitYear < 10 ? '0' + twoDigitYear : twoDigitYear;

        outputString = outputString.replace("yy", twoDigitYear);

        outputString = outputString.replace("mmmm", longMonths[dateObject.getUTCMonth()]);
        outputString = outputString.replace("mmm", shortMonths[dateObject.getUTCMonth()]);
        outputString = outputString.replace("mm", ("0" + (dateObject.getUTCMonth() + 1)).slice(-2));
        outputString = outputString.replace("dd", ("0" + dateObject.getUTCDate()).slice(-2));

        outputString = outputString.replace("hh", ("0" + dateObject.getUTCHours()).slice(-2));
        outputString = outputString.replace("ii", ("0" + dateObject.getUTCMinutes()).slice(-2));
        let secStr = ("0" + dateObject.getUTCSeconds()).slice(-2);
        let milliStr = ("00" + dateObject.getUTCMilliseconds()).slice(-3);
        outputString = outputString.replace("ss.frac", secStr + "." + milliStr);
        outputString = outputString.replace("ss", secStr);

        return outputString;
    }

    function getFormatString(dateString) {
        var dateParts = dateString.split(/[/ :]/),
            hasDatePart = dateString.indexOf('/') >= 0,
            formatString = 'yyyy/mm/dd hh:ii:ss';

        if (dateParts.length >= 1) {
            formatString = hasDatePart ? 'yyyy' : 'hh';
        }

        if (dateParts.length >= 2) {
            formatString += hasDatePart ? '/mm' : ':ii';
        }

        if (dateParts.length >= 3) {
            formatString += hasDatePart ? '/dd' : ':ss';
        }

        if (dateParts.length >= 4) {
            formatString += ' hh';
        }

        if (dateParts.length >= 5) {
            formatString += ':ii';
        }

        if (dateParts.length === 6) {
            formatString += ':ss';
        }

        return formatString;
    }

    return {
        parse: parse,
        getFormatString: getFormatString,
        formatDateNumber: formatDateNumber
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.gridDetectionCore = (function() {
    var hasHorizontal, hasVertical, xFrac = 0.1,
        yFrac = 0.1;

    function run(autoDetector) {
        var gridData = new Set(),
            xi, yi, xmin = autoDetector.gridMask.xmin,
            xmax = autoDetector.gridMask.xmax,
            ymin = autoDetector.gridMask.ymin,
            ymax = autoDetector.gridMask.ymax,
            dw = autoDetector.imageWidth,
            dh = autoDetector.imageHeight,
            linePixCount;

        if (hasVertical) {

            for (xi = xmin; xi <= xmax; xi++) {
                linePixCount = 0;
                for (yi = ymin; yi < ymax; yi++) {
                    if (autoDetector.binaryData.has(yi * dw + xi)) {
                        linePixCount++;
                    }
                }
                if (linePixCount > yFrac * (ymax - ymin)) {
                    for (yi = ymin; yi < ymax; yi++) {
                        gridData.add(yi * dw + xi);
                    }
                }
            }
        }

        if (hasHorizontal) {

            for (yi = ymin; yi <= ymax; yi++) {
                linePixCount = 0;
                for (xi = xmin; xi <= xmax; xi++) {
                    if (autoDetector.binaryData.has(yi * dw + xi)) {
                        linePixCount++;
                    }
                }
                if (linePixCount > xFrac * (xmax - xmin)) {
                    for (xi = xmin; xi <= xmax; xi++) {
                        gridData.add(yi * dw + xi);
                    }
                }
            }
        }

        return gridData;
    }

    function setHorizontalParameters(has_horizontal, x_perc) {
        hasHorizontal = has_horizontal;
        xFrac = Math.abs(parseFloat(x_perc) / 100.0);
    }

    function setVerticalParameters(has_vertical, y_perc) {
        hasVertical = has_vertical;
        yFrac = Math.abs(parseFloat(y_perc) / 100.0);
    }

    return {
        run: run,
        setHorizontalParameters: setHorizontalParameters,
        setVerticalParameters: setVerticalParameters
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

/* Parse user provided expressions, dates etc. */
var wpd = wpd || {};

wpd.InputParser = class {
    constructor() {
        // public:
        this.isValid = false;
        this.isDate = false;
        this.formatting = null;
        this.isArray = false;
    }

    parse(input) {
        this.isValid = false;
        this.isDate = false;
        this.formatting = null;

        if (input == null) {
            return null;
        }

        if (typeof input === "string") {
            input = input.trim();

            if (input.indexOf('^') >= 0) {
                return null;
            }
        }

        let parsedDate = wpd.dateConverter.parse(input);
        if (parsedDate != null) {
            this.isValid = true;
            this.isDate = true;
            this.formatting = wpd.dateConverter.getFormatString(input);
            return parsedDate;
        }

        let parsedArray = this._parseArray(input);
        if (parsedArray != null) {
            this.isValid = true;
            this.isArray = true;
            // check if input has dates
            if (this._hasDates(input)) {
                this.isDate = true;
                this.formatting = wpd.dateConverter.getFormatString(parsedArray[0]);
            }
            return parsedArray;
        }

        let parsedFloat = parseFloat(input);
        if (!isNaN(parsedFloat)) {
            this.isValid = true;
            return parsedFloat;
        }

        return null;
    }

    _hasDates(input) {
        if (input.indexOf("/") > 0 || input.indexOf(":") > 0) {
            return true;
        }
        return false;
    }

    _parseArray(input) {
        // e.g. convert "[1.2, 3.4, 100]" to an array [1.2, 3.4, 100]
        // TODO: support comma decimal separators somehow...
        if (input.indexOf("[") < 0 || input.indexOf("]") < 0) {
            return null;
        }

        if (this._hasDates(input)) {
            let valArray = input.replace("[", "").replace("]", "").split(",").map(v => v.trim());
            if (valArray.length == 0) {
                return null;
            }
            return valArray;
        } else { // no dates, return an array of floats
            let valArray = input.replace("[", "").replace("]", "").split(",").map(v => parseFloat(v)).filter(v => !isNaN(v));
            if (valArray.length == 0) {
                return null;
            }
            return valArray;
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

/**
 * Calculate inverse tan with range between 0, 2*pi.
 */
var wpd = wpd || {};

wpd.taninverse = function(y, x) {
    var inv_ans;
    if (y > 0) // I & II
        inv_ans = Math.atan2(y, x);
    else if (y <= 0) // III & IV
        inv_ans = Math.atan2(y, x) + 2 * Math.PI;

    if (inv_ans >= 2 * Math.PI)
        inv_ans = 0.0;
    return inv_ans;
};

wpd.sqDist2d = function(x1, y1, x2, y2) {
    return (x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2);
};

wpd.sqDist3d = function(
    x1, y1, z1, x2, y2,
    z2) {
    return (x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2) + (z1 - z2) * (z1 - z2);
};

wpd.dist2d = function(x1, y1, x2, y2) {
    return Math.sqrt(wpd.sqDist2d(x1, y1, x2, y2));
};

wpd.dist3d = function(x1, y1, z1, x2, y2,
    z2) {
    return Math.sqrt(wpd.sqDist3d(x1, y1, z1, x2, y2, z2));
};

wpd.mat = (function() {
    function det2x2(m) {
        return m[0] * m[3] - m[1] * m[2];
    }

    function inv2x2(m) {
        var det = det2x2(m);
        return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
    }

    function mult2x2(m1, m2) {
        return [
            m1[0] * m2[0] + m1[1] * m2[2], m1[0] * m2[1] + m1[1] * m2[3],
            m1[2] * m2[0] + m1[3] * m2[2], m1[2] * m2[1] + m1[3] * m2[3]
        ];
    }

    function mult2x2Vec(m, v) {
        return [m[0] * v[0] + m[1] * v[1], m[2] * v[0] + m[3] * v[1]];
    }

    function multVec2x2(v, m) {
        return [m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1]];
    }

    return {
        det2x2: det2x2,
        inv2x2: inv2x2,
        mult2x2: mult2x2,
        mult2x2Vec: mult2x2Vec,
        multVec2x2: multVec2x2
    };
})();

wpd.cspline =
    function(x, y) {
        var len = x.length,
            cs = {
                x: x,
                y: y,
                len: len,
                d: []
            },
            l = [],
            b = [],
            i;

        /* TODO: when len = 1, return the same value. For len = 2, do a linear interpolation */
        if (len < 3) {
            return null;
        }

        b[0] = 2.0;
        l[0] = 3.0 * (y[1] - y[0]);
        for (i = 1; i < len - 1; ++i) {
            b[i] = 4.0 - 1.0 / b[i - 1];
            l[i] = 3.0 * (y[i + 1] - y[i - 1]) - l[i - 1] / b[i - 1];
        }

        b[len - 1] = 2.0 - 1.0 / b[len - 2];
        l[len - 1] = 3.0 * (y[len - 1] - y[len - 2]) - l[len - 2] / b[len - 1];

        i = len - 1;
        cs.d[i] = l[i] / b[i];
        while (i > 0) {
            --i;
            cs.d[i] = (l[i] - cs.d[i + 1]) / b[i];
        }

        return cs;
    };

wpd.cspline_interp =
    function(cs, x) {
        var i = 0,
            t, a, b, c, d;
        if (x >= cs.x[cs.len - 1] || x < cs.x[0]) {
            return null;
        }

        /* linear search to find the index */
        while (x > cs.x[i]) {
            i++;
        }

        i = (i > 0) ? i - 1 : 0;
        t = (x - cs.x[i]) / (cs.x[i + 1] - cs.x[i]);
        a = cs.y[i];
        b = cs.d[i];
        c = 3.0 * (cs.y[i + 1] - cs.y[i]) - 2.0 * cs.d[i] - cs.d[i + 1];
        d = 2.0 * (cs.y[i] - cs.y[i + 1]) + cs.d[i] + cs.d[i + 1];
        return a + b * t + c * t * t + d * t * t * t;
    };


// Get circle center and radius from three 2D points
wpd.getCircleFrom3Pts = function(pts) {
    let Ax = pts[0][0];
    let Bx = pts[1][0];
    let Cx = pts[2][0];
    let Ay = pts[0][1];
    let By = pts[1][1];
    let Cy = pts[2][1];
    let a = wpd.dist2d(Cx, Cy, Bx, By);
    let b = wpd.dist2d(Ax, Ay, Cx, Cy);
    let c = wpd.dist2d(Bx, By, Ax, Ay);
    let s = (a + b + c) / 2.0;
    let R = (a * b * c) / 4.0 / Math.sqrt(s * (s - a) * (s - b) * (s - c));
    let b1 = a * a * (b * b + c * c - a * a);
    let b2 = b * b * (a * a + c * c - b * b);
    let b3 = c * c * (a * a + b * b - c * c);
    let X = [
        (Ax * b1 + Bx * b2 + Cx * b3) / (b1 + b2 + b3),
        (Ay * b1 + By * b2 + Cy * b3) / (b1 + b2 + b3)
    ];
    return {
        "x0": X[0],
        "y0": X[1],
        "radius": R,
    };
};

wpd.normalizeAngleDeg = function(angleDeg) {
    let normDeg = angleDeg % 360;
    if (normDeg < 0) {
        normDeg += 360.0;
    }
    return normDeg;
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Number formatting shared by "View Data" and "Export All Datasets", plus the
// formatting settings (digits, style, separators), which are remembered
// between sessions in localStorage.
wpd.numberFormat = (function() {
    const storageKey = 'wpd-number-format';

    const defaults = {
        digits: 5,
        style: 'ignore', // ignore | fixed | precision | exponential
        decimalSeparator: 'auto', // auto | point | comma
        columnSeparator: ', '
    };

    function localeDecimalSeparator() {
        return (1.1).toLocaleString().replace(/\d/g, '') || '.';
    }

    // the actual character for a decimalSeparator setting
    function decimalSeparatorChar(setting) {
        if (setting === 'point') {
            return '.';
        }
        if (setting === 'comma') {
            return ',';
        }
        return localeDecimalSeparator();
    }

    // "\t" typed in the column separator box means a tab
    function columnSeparatorChar(setting) {
        return String(setting).replace(/[^\\]\\t/, "\t").replace(/^\\t/, "\t");
    }

    // Round a number per style/digits, keeping it a number (for .mat/.xlsx/.py).
    function roundNumber(value, style, digits) {
        if (typeof value !== 'number' || !(digits >= 0)) {
            return value;
        }
        if (style === 'fixed') {
            return parseFloat(value.toFixed(digits));
        } else if (style === 'precision' && digits >= 1) {
            return parseFloat(value.toPrecision(digits));
        } else if (style === 'exponential') {
            return parseFloat(value.toExponential(digits));
        }
        return value;
    }

    // Format one value as text. Strings (labels, dates already formatted)
    // pass through; null/undefined become empty.
    function formatValue(value, settings) {
        if (value == null) {
            return '';
        }
        if (typeof value !== 'number') {
            return String(value);
        }
        const digits = parseInt(settings.digits, 10);
        let text;
        if (settings.style === 'fixed' && digits >= 0) {
            text = value.toFixed(digits);
        } else if (settings.style === 'precision' && digits >= 1) {
            text = value.toPrecision(digits);
        } else if (settings.style === 'exponential' && digits >= 0) {
            text = value.toExponential(digits);
        } else {
            text = value.toString();
        }
        return text.replace('.', decimalSeparatorChar(settings.decimalSeparator));
    }

    // Quote a text cell if it contains the column separator, a quote or a
    // line break, so labels like "Smith, J." don't split into two columns.
    function quoteCell(text, columnSeparator) {
        const sep = columnSeparatorChar(columnSeparator).trim() || columnSeparatorChar(columnSeparator);
        if ((sep !== '' && text.indexOf(sep) >= 0) || /["\n\r]/.test(text)) {
            return '"' + text.replace(/"/g, '""') + '"';
        }
        return text;
    }

    function formatRow(values, settings) {
        return values.map(v => quoteCell(formatValue(v, settings), settings.columnSeparator))
            .join(columnSeparatorChar(settings.columnSeparator));
    }

    // If the column separator is the decimal separator, numbers become
    // ambiguous; pick a different column separator.
    function resolveConflicts(settings) {
        const resolved = Object.assign({}, settings);
        if (columnSeparatorChar(resolved.columnSeparator).trim() ===
            decimalSeparatorChar(resolved.decimalSeparator)) {
            resolved.columnSeparator = decimalSeparatorChar(resolved.decimalSeparator) === ',' ?
                '; ' : ', ';
        }
        return resolved;
    }

    function loadSettings() {
        let saved = {};
        try {
            saved = JSON.parse(window.localStorage.getItem(storageKey)) || {};
        } catch (e) {
            saved = {};
        }
        return resolveConflicts(Object.assign({}, defaults, saved));
    }

    function saveSettings(settings) {
        try {
            window.localStorage.setItem(storageKey, JSON.stringify({
                digits: settings.digits,
                style: settings.style,
                decimalSeparator: settings.decimalSeparator,
                columnSeparator: settings.columnSeparator
            }));
        } catch (e) {
            // storage unavailable (e.g. private mode): settings last for this session only
        }
    }

    // Read/write a set of form controls named <prefix>-digits, -style,
    // -decimal-separator and -separator.
    function readControls(prefix) {
        return {
            digits: parseInt(document.getElementById(prefix + '-digits').value, 10),
            style: document.getElementById(prefix + '-style').value,
            decimalSeparator: document.getElementById(prefix + '-decimal-separator').value,
            columnSeparator: document.getElementById(prefix + '-separator').value
        };
    }

    function writeControls(prefix, settings) {
        document.getElementById(prefix + '-digits').value = settings.digits;
        document.getElementById(prefix + '-style').value = settings.style;
        document.getElementById(prefix + '-decimal-separator').value = settings.decimalSeparator;
        document.getElementById(prefix + '-separator').value = settings.columnSeparator;
    }

    return {
        defaults: defaults,
        decimalSeparatorChar: decimalSeparatorChar,
        columnSeparatorChar: columnSeparatorChar,
        roundNumber: roundNumber,
        formatValue: formatValue,
        quoteCell: quoteCell,
        formatRow: formatRow,
        resolveConflicts: resolveConflicts,
        loadSettings: loadSettings,
        saveSettings: saveSettings,
        readControls: readControls,
        writeControls: writeControls
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Plot information

wpd.PlotData = class {
    constructor() {
        this._topColors = null;
        this._axesColl = [];
        this._datasetColl = [];
        this._measurementColl = [];
        this._objectAxesMap = new Map();
        this._datasetAutoDetectionDataMap = new Map();
        this._gridDetectionData = null;
    }

    reset() {
        this._axesColl = [];
        this._datasetColl = [];
        this._measurementColl = [];
        this._objectAxesMap = new Map();
        this._datasetAutoDetectionDataMap = new Map();
        this._gridDetectionData = null;
    }

    setTopColors(topColors) {
        this._topColors = topColors;
    }

    getTopColors(topColors) {
        return this._topColors;
    }

    addAxes(ax) {
        this._axesColl.push(ax);
    }

    getAxesColl() {
        return this._axesColl;
    }

    getAxesNames() {
        let names = [];
        this._axesColl.forEach((ax) => {
            names.push(ax.name);
        });
        return names;
    }

    deleteAxes(ax) {
        let axIdx = this._axesColl.indexOf(ax);
        if (axIdx >= 0) {
            this._axesColl.splice(axIdx, 1);

            // take care of dependents
            this._objectAxesMap.forEach((val, key, map) => {
                if (val === ax) {
                    map.set(key, null);
                }
            });
        }
    }

    getAxesCount() {
        return this._axesColl.length;
    }

    addDataset(ds) {
        this._datasetColl.push(ds);
    }

    getDatasets() {
        return this._datasetColl;
    }

    getDatasetNames() {
        let names = [];
        this._datasetColl.forEach((ds) => {
            names.push(ds.name);
        });
        return names;
    }

    getDatasetCount() {
        return this._datasetColl.length;
    }

    addMeasurement(ms, skipAutoAttach) {
        this._measurementColl.push(ms);

        // if this is a distance measurement, then attach to first existing image or map axes:
        if (!skipAutoAttach && ms instanceof wpd.DistanceMeasurement && this._axesColl.length > 0) {
            for (let aIdx = 0; aIdx < this._axesColl.length; aIdx++) {
                if (this._axesColl[aIdx] instanceof wpd.MapAxes || this._axesColl[aIdx] instanceof wpd.ImageAxes) {
                    this.setAxesForMeasurement(ms, this._axesColl[aIdx]);
                    break;
                }
            }
        }
    }

    getMeasurementColl() {
        return this._measurementColl;
    }

    getMeasurementsByType(mtype) {
        let mcoll = [];
        this._measurementColl.forEach(m => {
            if (m instanceof mtype) {
                mcoll.push(m);
            }
        });
        return mcoll;
    }

    deleteMeasurement(ms) {
        var msIdx = this._measurementColl.indexOf(ms);
        if (msIdx >= 0) {
            this._measurementColl.splice(msIdx, 1);
            this._objectAxesMap.delete(ms);
        }
    }

    setAxesForDataset(ds, ax) {
        this._objectAxesMap.set(ds, ax);
    }

    setAxesForMeasurement(ms, ax) {
        this._objectAxesMap.set(ms, ax);
    }

    setAutoDetectionDataForDataset(ds, autoDetectionData) {
        this._datasetAutoDetectionDataMap.set(ds, autoDetectionData);
    }

    getAxesForDataset(ds) {
        return this._objectAxesMap.get(ds);
    }

    getAxesForMeasurement(ms) {
        return this._objectAxesMap.get(ms);
    }

    getAutoDetectionDataForDataset(ds) {
        let ad = this._datasetAutoDetectionDataMap.get(ds);
        if (ad == null) { // create one if no autodetection data is present!
            ad = new wpd.AutoDetectionData();
            this.setAutoDetectionDataForDataset(ds, ad);
        }
        return ad;
    }

    getGridDetectionData() {
        if (this._gridDetectionData == null) {
            this._gridDetectionData = new wpd.GridDetectionData();
        }
        return this._gridDetectionData;
    }

    deleteDataset(ds) {
        var dsIdx = this._datasetColl.indexOf(ds);
        if (dsIdx >= 0) {
            this._datasetColl.splice(dsIdx, 1);
            this._objectAxesMap.delete(ds);
            this._datasetAutoDetectionDataMap.delete(ds);
        }
    }

    _deserializePreVersion4(data) {
        // read axes info
        if (data.axesType == null) {
            return true;
        }
        if (data.axesType !== "ImageAxes" &&
            (data.calibration == null || data.axesParameters == null)) {
            return false;
        }

        // get calibration points
        let calibration = null;
        if (data.axesType !== "ImageAxes") {
            if (data.axesType === "TernaryAxes") {
                calibration = new wpd.Calibration(3);
            } else {
                calibration = new wpd.Calibration(2);
            }
            for (let calIdx = 0; calIdx < data.calibration.length; calIdx++) {
                calibration.addPoint(data.calibration[calIdx].px, data.calibration[calIdx].py,
                    data.calibration[calIdx].dx, data.calibration[calIdx].dy,
                    data.calibration[calIdx].dz);
            }
        }

        let axes = null;
        if (data.axesType === "XYAxes") {
            axes = new wpd.XYAxes();
            calibration.labels = ['X1', 'X2', 'Y1', 'Y2'];
            calibration.labelPositions = ['N', 'N', 'E', 'E'];
            calibration.maxPointCount = 4;
            axes.calibrate(calibration, data.axesParameters.isLogX, data.axesParameters.isLogY);
        } else if (data.axesType === "BarAxes") {
            axes = new wpd.BarAxes();
            calibration.labels = ['P1', 'P2'];
            calibration.labelPositions = ['S', 'S'];
            calibration.maxPointCount = 2;
            axes.calibrate(calibration, data.axesParameters.isLog);
        } else if (data.axesType === "PolarAxes") {
            axes = new wpd.PolarAxes();
            calibration.labels = ['Origin', 'P1', 'P2'];
            calibration.labelPositions = ['E', 'S', 'S'];
            calibration.maxPointCount = 3;
            axes.calibrate(calibration, data.axesParameters.isDegrees,
                data.axesParameters.isClockwise);
        } else if (data.axesType === "TernaryAxes") {
            axes = new wpd.TernaryAxes();
            calibration.labels = ['A', 'B', 'C'];
            calibration.labelPositions = ['S', 'S', 'E'];
            calibration.maxPointCount = 3;
            axes.calibrate(calibration, data.axesParameters.isRange100,
                data.axesParameters.isNormalOrientation);
        } else if (data.axesType === "MapAxes") {
            axes = new wpd.MapAxes();
            calibration.labels = ['P1', 'P2'];
            calibration.labelPositions = ['S', 'S'];
            calibration.maxPointCount = 2;
            axes.calibrate(calibration, data.axesParameters.scaleLength,
                data.axesParameters.unitString, "top-left", 0);
        } else if (data.axesType === "ImageAxes") {
            axes = new wpd.ImageAxes();
        }

        if (axes != null) {
            this._axesColl.push(axes);
        }

        // datasets
        if (data.dataSeries != null) {
            for (let dsIdx = 0; dsIdx < data.dataSeries.length; dsIdx++) {
                const dsData = data.dataSeries[dsIdx];
                let ds = new wpd.Dataset();
                ds.name = dsData.name;
                if (dsData.metadataKeys != null && dsData.metadataKeys.length > 0) {
                    ds.setMetadataKeys(dsData.metadataKeys.map(k => k.toLowerCase()));
                }
                for (let pxIdx = 0; pxIdx < dsData.data.length; pxIdx++) {
                    // only label key existed in the past
                    if (dsData.metadataKeys.length > 0) {
                        const metadataKey = dsData.metadataKeys[0].toLowerCase();
                        const metadataValue = dsData.data[pxIdx].metadata[0];
                        ds.addPixel(dsData.data[pxIdx].x, dsData.data[pxIdx].y, {
                            [metadataKey]: metadataValue
                        });
                    } else {
                        ds.addPixel(dsData.data[pxIdx].x, dsData.data[pxIdx].y);
                    }
                }
                this.addDataset(ds);
                this.setAxesForDataset(ds, axes);
            }
        }

        // measurements

        // distances
        if (data.distanceMeasurementData != null) {
            let dist = new wpd.DistanceMeasurement();
            for (let cIdx = 0; cIdx < data.distanceMeasurementData.length; cIdx++) {
                dist.addConnection(data.distanceMeasurementData[cIdx]);
            }
            this.addMeasurement(dist);
            if (axes instanceof wpd.MapAxes) {
                this.setAxesForMeasurement(dist, axes);
            }
        }

        // angles
        if (data.angleMeasurementData != null) {
            let ang = new wpd.AngleMeasurement();
            for (let cIdx = 0; cIdx < data.angleMeasurementData.length; cIdx++) {
                ang.addConnection(data.angleMeasurementData[cIdx]);
            }
            this.addMeasurement(ang);
        }

        return true;
    }

    _deserializeVersion4(data) {
        // collect page data if it exists
        let documentMetadata = {};

        const collectMetadata = (group, type, key, object) => {
            if (!documentMetadata[group])
                documentMetadata[group] = {};
            if (!documentMetadata[group][type])
                documentMetadata[group][type] = {};
            if (!documentMetadata[group][type][key])
                documentMetadata[group][type][key] = [];
            documentMetadata[group][type][key].push(object);
        };

        // axes data
        if (data.axesColl != null) {
            for (let axIdx = 0; axIdx < data.axesColl.length; axIdx++) {
                const axData = data.axesColl[axIdx];

                // get calibration
                let calibration = null;
                if (axData.type !== "ImageAxes") {
                    if (axData.type === "TernaryAxes") {
                        calibration = new wpd.Calibration(3);
                    } else {
                        calibration = new wpd.Calibration(2);
                    }
                    for (let calIdx = 0; calIdx < axData.calibrationPoints.length; calIdx++) {
                        calibration.addPoint(axData.calibrationPoints[calIdx].px,
                            axData.calibrationPoints[calIdx].py,
                            axData.calibrationPoints[calIdx].dx,
                            axData.calibrationPoints[calIdx].dy,
                            axData.calibrationPoints[calIdx].dz);
                    }
                }

                // create axes
                let axes = null;
                if (axData.type === "XYAxes") {
                    axes = new wpd.XYAxes();
                    calibration.labels = ['X1', 'X2', 'Y1', 'Y2'];
                    calibration.labelPositions = ['N', 'N', 'E', 'E'];
                    calibration.maxPointCount = 4;
                    axes.calibrate(calibration, axData.isLogX, axData.isLogY, axData.noRotation);
                } else if (axData.type === "BarAxes") {
                    axes = new wpd.BarAxes();
                    calibration.labels = ['P1', 'P2'];
                    calibration.labelPositions = ['S', 'S'];
                    calibration.maxPointCount = 2;
                    axes.calibrate(calibration, axData.isLog,
                        axData.isRotated == null ? false : axData.isRotated);
                } else if (axData.type === "PolarAxes") {
                    axes = new wpd.PolarAxes();
                    calibration.labels = ['Origin', 'P1', 'P2'];
                    calibration.labelPositions = ['E', 'S', 'S'];
                    calibration.maxPointCount = 3;
                    axes.calibrate(calibration, axData.isDegrees, axData.isClockwise, axData.isLog);
                } else if (axData.type === "TernaryAxes") {
                    axes = new wpd.TernaryAxes();
                    calibration.labels = ['A', 'B', 'C'];
                    calibration.labelPositions = ['S', 'S', 'E'];
                    calibration.maxPointCount = 3;
                    axes.calibrate(calibration, axData.isRange100, axData.isNormalOrientation);
                } else if (axData.type === "MapAxes") {
                    axes = new wpd.MapAxes();
                    calibration.labels = ['P1', 'P2'];
                    calibration.labelPositions = ['S', 'S'];
                    calibration.maxPointCount = 2;
                    let originLocation = axData.originLocation != null ? axData.originLocation : "top-left";
                    let imageHeight = axData.imageHeight != null ? parseInt(axData.imageHeight, 10) : 0;
                    axes.calibrate(calibration, axData.scaleLength, axData.unitString, originLocation, imageHeight);
                } else if (axData.type === "ImageAxes") {
                    axes = new wpd.ImageAxes();
                } else if (axData.type === "CircularChartRecorderAxes") {
                    axes = new wpd.CircularChartRecorderAxes();
                    calibration.labels = ['(T0,R0)', '(T0,R1)', '(T0,R2)', '(T1,R2)', '(T2,R2)'];
                    calibration.labelPositions = ['S', 'S', 'S', 'S', 'S'];
                    calibration.maxPointCount = 5;
                    axes.calibrate(calibration, axData.startTime, axData.rotationTime == null ? "week" : axData.rotationTime, axData.rotationDirection == null ? "anticlockwise" : axData.rotationDirection);
                }

                if (axes != null) {
                    axes.name = axData.name;

                    if (axData.metadata !== undefined) {
                        axes.setMetadata(axData.metadata);
                    }

                    this._axesColl.push(axes);

                    // collect document metadata
                    if (axData.file !== undefined) {
                        collectMetadata('file', 'axes', axData.file, axes);
                    }
                    if (axData.page !== undefined) {
                        collectMetadata('page', 'axes', axData.page, axes);
                    }
                }
            }
        }

        // datasets
        if (data.datasetColl != null) {
            for (let dsIdx = 0; dsIdx < data.datasetColl.length; dsIdx++) {
                const dsData = data.datasetColl[dsIdx];
                let ds = new wpd.Dataset();
                ds.name = dsData.name;
                if (dsData.colorRGB != null) {
                    ds.colorRGB = new wpd.Color(dsData.colorRGB[0], dsData.colorRGB[1], dsData.colorRGB[2]);
                }
                // dataset metadata
                if (dsData.metadata !== undefined) {
                    ds.setMetadata(dsData.metadata);
                }
                // data point groups
                if (dsData.groupNames !== undefined) {
                    ds.setPointGroups(dsData.groupNames);
                }
                // data points metadata keys
                if (dsData.metadataKeys != null) {
                    ds.setMetadataKeys(dsData.metadataKeys);
                }

                // data points
                for (let pxIdx = 0; pxIdx < dsData.data.length; pxIdx++) {
                    // for backwards compatibility; metadata was updated from array
                    // to object
                    let metadata = dsData.data[pxIdx].metadata;
                    if (dsData.data[pxIdx].metadata != null) {
                        if (Array.isArray(metadata)) {
                            // transform metadata array into object
                            metadata = metadata.reduce((obj, val, idx) => {
                                return {
                                    ...obj,
                                    [dsData.metadataKeys[idx]]: val
                                };
                            }, {});
                        }
                    }
                    // set point group data, if present
                    if (
                        ds.hasPointGroups() &&
                        dsData.data[pxIdx].tuple !== undefined &&
                        dsData.data[pxIdx].group !== undefined
                    ) {
                        // addEmptyTupleAt checks if tuple exists
                        ds.addEmptyTupleAt(dsData.data[pxIdx].tuple);
                        ds.addToTupleAt(dsData.data[pxIdx].tuple, dsData.data[pxIdx].group, pxIdx);
                    }
                    ds.addPixel(dsData.data[pxIdx].x, dsData.data[pxIdx].y, metadata);
                }
                this._datasetColl.push(ds);

                // collect document metadata
                if (dsData.file !== undefined) {
                    collectMetadata('file', 'datasets', dsData.file, ds);
                }
                if (dsData.page !== undefined) {
                    collectMetadata('page', 'datasets', dsData.page, ds);
                }

                // set axes for this dataset
                const axIdx = this.getAxesNames().indexOf(dsData.axesName);
                if (axIdx >= 0) {
                    this.setAxesForDataset(ds, this._axesColl[axIdx]);
                }

                // autodetector
                if (dsData.autoDetectionData != null) {
                    let autoDetectionData = new wpd.AutoDetectionData();
                    autoDetectionData.deserialize(dsData.autoDetectionData);
                    this.setAutoDetectionDataForDataset(ds, autoDetectionData);
                }
            }
        }

        // measurements
        if (data.measurementColl != null) {
            for (let msIdx = 0; msIdx < data.measurementColl.length; msIdx++) {
                const msData = data.measurementColl[msIdx];
                let ms = null;
                if (msData.type === "Distance") {
                    ms = new wpd.DistanceMeasurement();
                    this._measurementColl.push(ms);
                    // set axes
                    const axIdx = this.getAxesNames().indexOf(msData.axesName);
                    if (axIdx >= 0) {
                        this.setAxesForMeasurement(ms, this._axesColl[axIdx]);
                    }
                } else if (msData.type === "Angle") {
                    ms = new wpd.AngleMeasurement();
                    this._measurementColl.push(ms);
                } else if (msData.type === "Area") {
                    ms = new wpd.AreaMeasurement();
                    this._measurementColl.push(ms);
                    // set axes
                    const axIdx = this.getAxesNames().indexOf(msData.axesName);
                    if (axIdx >= 0) {
                        this.setAxesForMeasurement(ms, this._axesColl[axIdx]);
                    }
                }
                if (ms != null) {
                    // add connections
                    for (let cIdx = 0; cIdx < msData.data.length; cIdx++) {
                        ms.addConnection(msData.data[cIdx]);
                    }

                    // collect document metadata
                    if (msData.file !== undefined) {
                        collectMetadata('file', 'measurements', msData.file, ms);
                    }
                    if (msData.page !== undefined) {
                        collectMetadata('page', 'measurements', msData.page, ms);
                    }
                }
            }
        }

        // misc
        if (data.misc != null) {
            documentMetadata.misc = data.misc;
        }

        return documentMetadata;
    }

    deserialize(data) {
        this.reset();
        try {
            if (data.wpd != null && data.wpd.version[0] === 3) {
                return this._deserializePreVersion4(data.wpd);
            }
            if (data.version != null && data.version[0] === 4) {
                return this._deserializeVersion4(data);
            }
            return true;
        } catch (e) {
            console.log(e);
            return false;
        }
    }

    serialize(documentMetadata) {
        let data = {};
        data.version = [4, 2];
        data.axesColl = [];
        data.datasetColl = [];
        data.measurementColl = [];

        // axes data
        for (let axIdx = 0; axIdx < this._axesColl.length; axIdx++) {
            const axes = this._axesColl[axIdx];
            let axData = {};
            axData.name = axes.name;

            // file and page metadata
            if (documentMetadata) {
                if (documentMetadata.file && documentMetadata.file.axes[axes.name] !== undefined) {
                    axData.file = documentMetadata.file.axes[axes.name];
                }
                if (documentMetadata.page && documentMetadata.page.axes[axes.name] !== undefined) {
                    axData.page = documentMetadata.page.axes[axes.name];
                }
            }

            // axes data
            if (axes instanceof wpd.XYAxes) {
                axData.type = "XYAxes";
                axData.isLogX = axes.isLogX();
                axData.isLogY = axes.isLogY();
                axData.noRotation = axes.noRotation();
            } else if (axes instanceof wpd.BarAxes) {
                axData.type = "BarAxes";
                axData.isLog = axes.isLog();
                axData.isRotated = axes.isRotated();
            } else if (axes instanceof wpd.PolarAxes) {
                axData.type = "PolarAxes";
                axData.isDegrees = axes.isThetaDegrees();
                axData.isClockwise = axes.isThetaClockwise();
                axData.isLog = axes.isRadialLog();
            } else if (axes instanceof wpd.TernaryAxes) {
                axData.type = "TernaryAxes";
                axData.isRange100 = axes.isRange100();
                axData.isNormalOrientation = axes.isNormalOrientation;
            } else if (axes instanceof wpd.MapAxes) {
                axData.type = "MapAxes";
                axData.scaleLength = axes.getScaleLength();
                axData.unitString = axes.getUnits();
                axData.originLocation = axes.getOriginLocation();
                axData.imageHeight = axes.getImageHeight();
            } else if (axes instanceof wpd.ImageAxes) {
                axData.type = "ImageAxes";
            } else if (axes instanceof wpd.CircularChartRecorderAxes) {
                axData.type = "CircularChartRecorderAxes";
                axData.startTime = axes.getStartTime();
                axData.rotationTime = axes.getRotationTime();
                axData.rotationDirection = axes.getRotationDirection();
            }

            // include axes metadata, if present
            if (Object.keys(axes.getMetadata()).length > 0) {
                axData.metadata = axes.getMetadata();
            }

            // calibration points
            if (!(axes instanceof wpd.ImageAxes)) {
                axData.calibrationPoints = [];
                for (let calIdx = 0; calIdx < axes.calibration.getCount(); calIdx++) {
                    axData.calibrationPoints.push(axes.calibration.getPoint(calIdx));
                }
            }

            data.axesColl.push(axData);
        }

        // datasets
        for (let dsIdx = 0; dsIdx < this._datasetColl.length; dsIdx++) {
            const ds = this._datasetColl[dsIdx];
            const axes = this.getAxesForDataset(ds);
            const autoDetectionData = this.getAutoDetectionDataForDataset(ds);

            // dataset information
            let dsData = {};
            dsData.name = ds.name;
            dsData.axesName = axes != null ? axes.name : "";
            dsData.colorRGB = ds.colorRGB.serialize();
            dsData.metadataKeys = ds.getMetadataKeys(); // point metadata keys
            // include file and page information, if present
            if (documentMetadata) {
                if (documentMetadata.file && documentMetadata.file.datasets[ds.name] !== undefined) {
                    dsData.file = documentMetadata.file.datasets[ds.name];
                }
                if (documentMetadata.page && documentMetadata.page.datasets[ds.name] !== undefined) {
                    dsData.page = documentMetadata.page.datasets[ds.name];
                }
            }
            // include point group names, if present
            if (ds.hasPointGroups()) {
                dsData.groupNames = ds.getPointGroups();
            }
            // include dataset metadata, if present
            if (Object.keys(ds.getMetadata()).length > 0) {
                // this is metadata on the dataset itself, not to be confused with metadataKeys which denote metadata keys on
                // each data point within the dataset
                dsData.metadata = ds.getMetadata();
            }

            // data points
            dsData.data = [];
            for (let pxIdx = 0; pxIdx < ds.getCount(); pxIdx++) {
                let px = ds.getPixel(pxIdx);

                // include point group data, if present
                if (ds.hasPointGroups()) {
                    const tupleIdx = ds.getTupleIndex(pxIdx)
                    const groupIdx = ds.getPointGroupIndexInTuple(tupleIdx, pxIdx);
                    if (tupleIdx > -1 && groupIdx > -1) {
                        px.tuple = tupleIdx;
                        px.group = groupIdx;
                    }
                }

                dsData.data[pxIdx] = px;
                if (axes != null) {
                    dsData.data[pxIdx].value = axes.pixelToData(px.x, px.y);
                }
            }
            dsData.autoDetectionData =
                autoDetectionData != null ? autoDetectionData.serialize() : null;
            data.datasetColl.push(dsData);
        }

        // measurements
        for (let msIdx = 0; msIdx < this._measurementColl.length; msIdx++) {
            const ms = this._measurementColl[msIdx];
            const axes = this.getAxesForMeasurement(ms);
            let msData = {};
            if (ms instanceof wpd.DistanceMeasurement) {
                msData.type = "Distance";
                msData.name = "Distance";
                msData.axesName = axes != null ? axes.name : "";
            } else if (ms instanceof wpd.AngleMeasurement) {
                msData.type = "Angle";
                msData.name = "Angle";
            } else if (ms instanceof wpd.AreaMeasurement) {
                msData.type = "Area";
                msData.name = "Area";
                msData.axesName = axes != null ? axes.name : "";
            }
            if (documentMetadata) {
                if (documentMetadata.file && documentMetadata.file.measurements[msIdx] !== undefined) {
                    msData.file = documentMetadata.file.measurements[msIdx];
                }
                if (documentMetadata.page && documentMetadata.page.measurements[msIdx] !== undefined) {
                    msData.page = documentMetadata.page.measurements[msIdx];
                }
            }
            msData.data = [];
            for (let cIdx = 0; cIdx < ms.connectionCount(); cIdx++) {
                msData.data.push(ms.getConnectionAt(cIdx));
            }
            data.measurementColl.push(msData);
        }

        if (documentMetadata && documentMetadata.misc) {
            data.misc = documentMetadata.misc;
        }

        return data;
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Run-length encoder/decoder (Mainly used for masks)
wpd.rle = {};

// wpd.rle.encode - Encode a sorted array of integers
wpd.rle.encode = function(sortedArray) {
    // return an array as [[pos, count], [pos, count], ... ]
    let ret = [];
    let prevVal = null;
    let item = [0, 0];
    for (let val of sortedArray) {
        if (prevVal == null) { // first item
            item = [val, 1];
        } else if (val == prevVal + 1) { // continued item
            item[1]++;
        } else { // item ended
            ret.push(item);
            item = [val, 1];
        }
        prevVal = val;
    }
    // add last item
    if (item[1] != 0) {
        ret.push(item);
    }

    return ret;
};

// wpd.rle.decode - Decode RLE array with data as [[pos, count], [pos, count], ... ] etc.
wpd.rle.decode = function(rleArray) {
    let ret = [];
    for (let item of rleArray) {
        let val = item[0];
        let count = item[1];
        for (let i = 0; i < count; ++i) {
            ret.push(val + i);
        }
    }
    return ret;
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.AveragingWindowAlgo = class {

    constructor() {
        this._xStep = 10;
        this._yStep = 10;
        this._wasRun = false;
    }

    getParamList(axes) {
        return {
            xStep: ['ΔX', 'Px', this._xStep],
            yStep: ['ΔY', 'Px', this._yStep]
        };
    }

    setParams(params) {
        this._xStep = parseFloat(params.xStep);
        this._yStep = parseFloat(params.yStep);
    }

    getParams() {
        return {
            xStep: this._xStep,
            yStep: this._yStep
        };
    }

    serialize() {
        return this._wasRun ? {
                algoType: "AveragingWindowAlgo",
                xStep: this._xStep,
                yStep: this._yStep
            } :
            null;
    }

    deserialize(obj) {
        this._xStep = obj.xStep;
        this._yStep = obj.yStep;
        this._wasRun = true;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        let algoCore = new wpd.AveragingWindowCore(
            autoDetector.binaryData, autoDetector.imageHeight, autoDetector.imageWidth, this._xStep,
            this._yStep, dataSeries);
        algoCore.run();
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.AveragingWindowCore = class {

    constructor(binaryData, imageHeight, imageWidth, dx, dy, dataSeries) {
        this._binaryData = binaryData;
        this._imageHeight = imageHeight;
        this._imageWidth = imageWidth;
        this._dx = dx;
        this._dy = dy;
        this._dataSeries = dataSeries;
    }

    run() {
        var xPoints = [],
            xPointsPicked = 0,
            pointsPicked = 0,
            dw = this._imageWidth,
            dh = this._imageHeight,
            blobAvg = [],
            coli, rowi, firstbloby, bi, blobs, blbi, xi, yi,
            pi, inRange, xxi, oldX, oldY, avgX, avgY, newX, newY, matches, xStep = this._dx,
            yStep = this._dy;

        this._dataSeries.clearAll();

        for (coli = 0; coli < dw; coli++) {

            blobs = -1;
            firstbloby = -2.0 * yStep;
            bi = 0;

            // Scan vertically for blobs:

            for (rowi = 0; rowi < dh; rowi++) {
                if (this._binaryData.has(rowi * dw + coli)) {
                    if (rowi > firstbloby + yStep) {
                        blobs = blobs + 1;
                        bi = 1;
                        blobAvg[blobs] = rowi;
                        firstbloby = rowi;
                    } else {
                        bi = bi + 1;
                        blobAvg[blobs] =
                            parseFloat((blobAvg[blobs] * (bi - 1.0) + rowi) / parseFloat(bi));
                    }
                }
            }

            if (blobs >= 0) {
                xi = coli + 0.5;
                for (blbi = 0; blbi <= blobs; blbi++) {
                    yi = blobAvg[blbi] + 0.5; // add 0.5 to shift to the middle of the pixels
                    // instead of the starting edge.

                    xPoints[xPointsPicked] = [];
                    xPoints[xPointsPicked][0] = parseFloat(xi);
                    xPoints[xPointsPicked][1] = parseFloat(yi);
                    xPoints[xPointsPicked][2] =
                        true; // true if not filtered, false if processed already
                    xPointsPicked = xPointsPicked + 1;
                }
            }
        }

        if (xPointsPicked === 0) {
            return;
        }

        for (pi = 0; pi < xPointsPicked; pi++) {
            if (xPoints[pi][2] === true) { // if still available
                inRange = true;
                xxi = pi + 1;

                oldX = xPoints[pi][0];
                oldY = xPoints[pi][1];

                avgX = oldX;
                avgY = oldY;

                matches = 1;

                while ((inRange === true) && (xxi < xPointsPicked)) {
                    newX = xPoints[xxi][0];
                    newY = xPoints[xxi][1];

                    if ((Math.abs(newX - oldX) <= xStep) && (Math.abs(newY - oldY) <= yStep) &&
                        (xPoints[xxi][2] === true)) {
                        avgX = (avgX * matches + newX) / (matches + 1.0);
                        avgY = (avgY * matches + newY) / (matches + 1.0);
                        matches = matches + 1;
                        xPoints[xxi][2] = false;
                    }

                    if (newX > oldX + 2 * xStep) {
                        inRange = false;
                    }

                    xxi = xxi + 1;
                }

                xPoints[pi][2] = false;

                pointsPicked = pointsPicked + 1;
                this._dataSeries.addPixel(parseFloat(avgX), parseFloat(avgY));
            }
        }
        xPoints = [];
        return this._dataSeries;
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.AveragingWindowWithStepSizeAlgo = class {

    constructor() {
        this._xmin = 0;
        this._xmax = 0;
        this._delx = 0.1;
        this._lineWidth = 30;
        this._ymin = 0;
        this._ymax = 0;
        this._wasRun = false;
    }

    getParamList(axes) {
        if (!this._wasRun) {
            if (axes != null && axes instanceof wpd.XYAxes) {
                let bounds = axes.getBounds();
                this._xmin = bounds.x1;
                this._xmax = bounds.x2;
                this._ymin = bounds.y3;
                this._ymax = bounds.y4;
            }
        }

        return {
            xmin: ["X_min", "Units", this._xmin],
            delx: ["ΔX Step", "Units", this._delx],
            xmax: ["X_max", "Units", this._xmax],
            ymin: ["Y_min", "Units", this._ymin],
            ymax: ["Y_max", "Units", this._ymax],
            lineWidth: ["Line width", "Px", this._lineWidth]
        };
    }

    setParams(params) {
        this._xmin = parseFloat(params.xmin);
        this._delx = parseFloat(params.delx);
        this._xmax = parseFloat(params.xmax);
        this._ymin = parseFloat(params.ymin);
        this._ymax = parseFloat(params.ymax);
        this._lineWidth = parseFloat(params.lineWidth);
    }

    getParams() {
        return {
            xmin: this._xmin,
            delx: this._delx,
            xmax: this._xmax,
            ymin: this._ymin,
            ymax: this._ymax,
            lineWidth: this._lineWidth
        };
    }

    serialize() {
        return this._wasRun ? {
                algoType: "AveragingWindowWithStepSizeAlgo",
                xmin: this._xmin,
                delx: this._delx,
                xmax: this._xmax,
                ymin: this._ymin,
                ymax: this._ymax,
                lineWidth: this._lineWidth
            } :
            null;
    }

    deserialize(obj) {
        this._xmin = obj.xmin;
        this._delx = obj.delx;
        this._xmax = obj.xmax;
        this._ymin = obj.ymin;
        this._ymax = obj.ymax;
        this._lineWidth = obj.lineWidth;
        this._wasRun = true;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        var pointsPicked = 0,
            dw = autoDetector.imageWidth,
            dh = autoDetector.imageHeight,
            blobx = [],
            bloby = [],
            xi, xmin_pix, xmax_pix, ymin_pix, ymax_pix, dpix,
            r_unit_per_pix, step_pix, blobActive, blobEntry, blobExit, blobExitLocked, ii, yi,
            mean_ii, mean_yi, pdata;

        dataSeries.clearAll();

        // a step that is zero, negative or too small to reach X_max in a
        // reasonable number of iterations would hang the browser
        if (!(this._delx > 0) || !isFinite(this._delx) ||
            (this._xmax - this._xmin) / this._delx > 1e6) {
            return;
        }

        for (xi = this._xmin; xi <= this._xmax; xi += this._delx) {
            step_pix = 1;

            pdata = axes.dataToPixel(xi, this._ymin);
            xmin_pix = pdata.x;
            ymin_pix = pdata.y;

            pdata = axes.dataToPixel(xi, this._ymax);
            xmax_pix = pdata.x;
            ymax_pix = pdata.y;

            dpix = Math.sqrt((ymax_pix - ymin_pix) * (ymax_pix - ymin_pix) +
                (xmax_pix - xmin_pix) * (xmax_pix - xmin_pix));
            r_unit_per_pix = (this._ymax - this._ymin) / dpix;

            blobActive = false;
            blobEntry = 0;
            blobExit = 0;
            // To account for noise or if actual thickness is less than specified thickness.
            // This flag helps to set blobExit at the end of the thin part or account for noise.
            blobExitLocked = false;

            for (ii = 0; ii <= dpix; ii++) {
                yi = -ii * step_pix * r_unit_per_pix + this._ymax;
                pdata = axes.dataToPixel(xi, yi);
                let xi_pix = pdata.x;
                let yi_pix = pdata.y;

                if (xi_pix >= 0 && xi_pix < dw && yi_pix >= 0 && yi_pix < dh) {
                    if (autoDetector.binaryData.has(parseInt(yi_pix, 10) * dw +
                            parseInt(xi_pix, 10))) {
                        if (blobActive === false) {
                            blobEntry = ii;
                            blobExit = blobEntry;
                            blobActive = true;
                            blobExitLocked = false;
                        }
                        // Resume collection, it was just noise
                        if (blobExitLocked === true) {
                            blobExit = ii;
                            blobExitLocked = false;
                        }
                    } else {

                        // collection ended before line thickness was hit. It could just be noise
                        // or it could be the actual end.
                        if (blobExitLocked === false) {
                            blobExit = ii;
                            blobExitLocked = true;
                        }
                    }

                    if (blobActive === true) {

                        if ((ii > blobEntry + this._lineWidth) || (ii == dpix - 1)) {
                            blobActive = false;

                            if (blobEntry > blobExit) {
                                blobExit = ii;
                            }

                            mean_ii = (blobEntry + blobExit) / 2.0;
                            mean_yi = -mean_ii * step_pix * r_unit_per_pix + this._ymax;

                            pdata = axes.dataToPixel(xi, mean_yi);
                            dataSeries.addPixel(parseFloat(pdata.x), parseFloat(pdata.y));
                            pointsPicked = pointsPicked + 1;
                        }
                    }
                }
            }
        }
    }
}
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.BarValue = class {

    constructor() {
        this.npoints = 0;
        this.avgValTop = 0;
        this.avgValBot = 0;
        this.avgX = 0;
    }

    append(x, valTop, valBot) {
        this.avgX = (this.npoints * this.avgX + x) / (this.npoints + 1.0);
        this.avgValTop = (this.npoints * this.avgValTop + valTop) / (this.npoints + 1.0);
        this.avgValBot = (this.npoints * this.avgValBot + valBot) / (this.npoints + 1.0);
        this.npoints++;
    }

    isPointInGroup(x, valTop, valBot, del_x, del_val) {
        if (this.npoints === 0) {
            return true;
        }
        if (Math.abs(this.avgX - x) <= del_x && Math.abs(this.avgValTop - valTop) <= del_val &&
            Math.abs(this.avgValBot - valBot) <= del_val) {
            return true;
        }
        return false;
    }
};

wpd.BarExtractionAlgo = class {

    constructor() {
        this._delX = 30;
        this._delVal = 10;
        this._wasRun = false;
    }

    getParamList(axes) {
        var orientationAxes = axes.getOrientation().axes;
        if (orientationAxes === 'Y') {
            return {
                delX: ['ΔX', 'Px', this._delX],
                delVal: ['ΔVal', 'Px', this._delVal]
            };
        } else {
            return {
                delX: ['ΔY', 'Px', this._delX],
                delVal: ['ΔVal', 'Px', this._delVal]
            };
        }
    }

    setParams(params) {
        this._delX = parseFloat(params.delX);
        this._delVal = parseFloat(params.delVal);
    }

    getParams(params) {
        return {
            delX: this._delX,
            delVal: this._delVal
        };
    }

    serialize() {
        return this._wasRun ? {
                algoType: "BarExtractionAlgo",
                delX: this._delX,
                delVal: this._delVal
            } :
            null;
    }

    deserialize(obj) {
        this._delX = obj.delX;
        this._delVal = obj.delVal;
        this._wasRun = true;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        var orientation = axes.getOrientation(),
            barValueColl = [],
            valTop, valBot, valCount, val,
            px, py, width = autoDetector.imageWidth,
            height = autoDetector.imageHeight,
            pixelAdded,
            barValuei, bv, dataVal, pxVal, mkeys, topVal, botVal,

            appendData = function(x, valTop, valBot, delX, delVal) {
                pixelAdded = false;
                for (barValuei = 0; barValuei < barValueColl.length; barValuei++) {
                    bv = barValueColl[barValuei];

                    if (bv.isPointInGroup(x, valTop, valBot, delX, delVal)) {
                        bv.append(x, valTop, valBot);
                        pixelAdded = true;
                        break;
                    }
                }
                if (!pixelAdded) {
                    bv = new wpd.BarValue();
                    bv.append(x, valTop, valBot);
                    barValueColl.push(bv);
                }
            };

        dataSeries.clearAll();

        // Switch directions based on axes orientation and direction of data along that axes:
        // For each direction, look for both top and bottom side of the bar to account for cases
        // where some bars are oriented in the increasing direction, while others are in a
        // decreasing direction
        if (orientation.axes === 'Y') {
            for (px = 0; px < width; px++) {
                valTop = 0;
                valBot = height - 1;
                valCount = 0;

                for (py = 0; py < height; py++) {
                    if (autoDetector.binaryData.has(py * width + px)) {
                        valTop = py;
                        valCount++;
                        break;
                    }
                }
                for (py = height - 1; py >= 0; py--) {
                    if (autoDetector.binaryData.has(py * width + px)) {
                        valBot = py;
                        valCount++;
                        break;
                    }
                }
                if (valCount === 2) { // found both top and bottom ends
                    appendData(px, valTop, valBot, this._delX, this._delVal);
                }
            }
        } else {
            for (py = 0; py < height; py++) {
                valTop = width - 1;
                valBot = 0;
                valCount = 0;

                for (px = width - 1; px >= 0; px--) {
                    if (autoDetector.binaryData.has(py * width + px)) {
                        valTop = px;
                        valCount++;
                        break;
                    }
                }
                for (px = 0; px < width; px++) {
                    if (autoDetector.binaryData.has(py * width + px)) {
                        valBot = px;
                        valCount++;
                        break;
                    }
                }
                if (valCount === 2) {
                    appendData(py, valTop, valBot, this._delX, this._delVal);
                }
            }
        }

        if (axes.dataPointsHaveLabels) {
            mkeys = dataSeries.getMetadataKeys();
            if (mkeys == null || mkeys[0] !== 'label') {
                dataSeries.setMetadataKeys(['label']);
            }
        }

        for (barValuei = 0; barValuei < barValueColl.length; barValuei++) {

            bv = barValueColl[barValuei];

            if (orientation.axes === 'Y') {
                valTop = axes.pixelToData(bv.avgX, bv.avgValTop)[0];
                valBot = axes.pixelToData(bv.avgX, bv.avgValBot)[0];
            } else {
                valTop = axes.pixelToData(bv.avgValTop, bv.avgX)[0];
                valBot = axes.pixelToData(bv.avgValBot, bv.avgX)[0];
            }

            if (valTop + valBot < 0) {
                val = orientation.direction === 'increasing' ? bv.avgValBot : bv.avgValTop;
            } else {
                val = orientation.direction === 'increasing' ? bv.avgValTop : bv.avgValBot;
            }

            if (axes.dataPointsHaveLabels) {

                if (orientation.axes === 'Y') {
                    dataSeries.addPixel(bv.avgX + 0.5, val + 0.5, {
                        "label": "Bar" + barValuei
                    });
                } else {
                    dataSeries.addPixel(val + 0.5, bv.avgX + 0.5, {
                        "label": "Bar" + barValuei
                    });
                }

            } else {

                if (orientation.axes === 'Y') {
                    dataSeries.addPixel(bv.avgX + 0.5, val + 0.5);
                } else {
                    dataSeries.addPixel(val + 0.5, bv.avgX + 0.5);
                }
            }
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.BlobDetectorAlgo = class {

    constructor() {
        this._minDia = 0;
        this._maxDia = 5000;
        this._wasRun = false;
    }

    getParamList(axes) {
        if (axes != null && axes instanceof wpd.MapAxes) {
            return {
                minDia: ['Min Diameter', 'Units', this._minDia],
                maxDia: ['Max Diameter', 'Units', this._maxDia]
            };
        }
        return {
            minDia: ['Min Diameter', 'Px', this._minDia],
            maxDia: ['Max Diameter', 'Px', this._maxDia]
        };
    }

    serialize() {
        return this._wasRun ? {
                algoType: "BlobDetectorAlgo",
                minDia: this._minDia,
                maxDia: this._maxDia
            } :
            null;
    }

    deserialize(obj) {
        this._minDia = obj.minDia;
        this._maxDia = obj.maxDia;
        this._wasRun = true;
    }

    setParams(params) {
        this._minDia = parseFloat(params.minDia);
        this._maxDia = parseFloat(params.maxDia);
    }

    getParams() {
        return {
            minDia: this._minDia,
            maxDia: this._maxDia
        };
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        var dw = autoDetector.imageWidth,
            dh = autoDetector.imageHeight,
            pixelVisited = [],
            blobCount = 0,
            blobs = [],
            xi, yi, blobPtIndex, bIndex, nxi, nyi, bxi, byi, pcount, dia;

        if (dw <= 0 || dh <= 0 || autoDetector.binaryData == null ||
            autoDetector.binaryData.size === 0) {
            return;
        }

        dataSeries.clearAll();
        dataSeries.setMetadataKeys(["area", "moment"]);

        for (xi = 0; xi < dw; xi++) {
            for (yi = 0; yi < dh; yi++) {
                if (autoDetector.binaryData.has(yi * dw + xi) &&
                    !(pixelVisited[yi * dw + xi] === true)) {

                    pixelVisited[yi * dw + xi] = true;

                    bIndex = blobs.length;

                    blobs[bIndex] = {
                        pixels: [{
                            x: xi,
                            y: yi
                        }],
                        centroid: {
                            x: xi,
                            y: yi
                        },
                        area: 1.0,
                        moment: 0.0
                    };

                    blobPtIndex = 0;
                    while (blobPtIndex < blobs[bIndex].pixels.length) {
                        bxi = blobs[bIndex].pixels[blobPtIndex].x;
                        byi = blobs[bIndex].pixels[blobPtIndex].y;

                        for (nxi = bxi - 1; nxi <= bxi + 1; nxi++) {
                            for (nyi = byi - 1; nyi <= byi + 1; nyi++) {
                                if (nxi >= 0 && nyi >= 0 && nxi < dw && nyi < dh) {
                                    if (!(pixelVisited[nyi * dw + nxi] === true) &&
                                        autoDetector.binaryData.has(nyi * dw + nxi)) {

                                        pixelVisited[nyi * dw + nxi] = true;

                                        pcount = blobs[bIndex].pixels.length;

                                        blobs[bIndex].pixels[pcount] = {
                                            x: nxi,
                                            y: nyi
                                        };

                                        blobs[bIndex].centroid.x =
                                            (blobs[bIndex].centroid.x * pcount + nxi) /
                                            (pcount + 1.0);
                                        blobs[bIndex].centroid.y =
                                            (blobs[bIndex].centroid.y * pcount + nyi) /
                                            (pcount + 1.0);
                                        blobs[bIndex].area = blobs[bIndex].area + 1.0;
                                    }
                                }
                            }
                        }
                        blobPtIndex = blobPtIndex + 1;
                    }
                }
            }
        }

        for (bIndex = 0; bIndex < blobs.length; bIndex++) {
            blobs[bIndex].moment = 0;
            for (blobPtIndex = 0; blobPtIndex < blobs[bIndex].pixels.length; blobPtIndex++) {
                blobs[bIndex].moment =
                    blobs[bIndex].moment +
                    (blobs[bIndex].pixels[blobPtIndex].x - blobs[bIndex].centroid.x) *
                    (blobs[bIndex].pixels[blobPtIndex].x - blobs[bIndex].centroid.x) +
                    (blobs[bIndex].pixels[blobPtIndex].y - blobs[bIndex].centroid.y) *
                    (blobs[bIndex].pixels[blobPtIndex].y - blobs[bIndex].centroid.y);
            }
            if (axes instanceof wpd.MapAxes) {
                blobs[bIndex].area = plotData.axes.pixelToDataArea(blobs[bIndex].area);
            }

            dia = 2.0 * Math.sqrt(blobs[bIndex].area / Math.PI);
            if (dia <= this._maxDia && dia >= this._minDia) {
                // add 0.5 pixel offset to shift to the center of the pixels.
                dataSeries.addPixel(blobs[bIndex].centroid.x + 0.5, blobs[bIndex].centroid.y + 0.5, {
                    "area": blobs[bIndex].area,
                    "moment": blobs[bIndex].moment
                });
            }
        }
    }
}
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Simple curve extraction with interpolation, but at user provided independents (x, theta etc.)
wpd.CustomIndependents = class {
    constructor() {
        this._xvals = [];
        this._ymin = 0;
        this._ymax = 0;
        this._curveWidth = 5;
        this._wasRun = false;
    }

    deserialize(obj) {
        this._xvals = obj.xvals;
        this._ymin = obj.ymin;
        this._ymax = obj.ymax;
        this._curveWidth = obj.curveWidth;
        this._wasRun = true;
    }

    setParams(params) {
        this._ymin = parseFloat(params.ymin);
        this._ymax = parseFloat(params.ymax);
        this._curveWidth = parseFloat(params.curveWidth);
    }

    getParams() {
        return {
            ymin: this._ymin,
            ymax: this._ymax,
            curveWidth: this._curveWidth
        };
    }

    getParamList(axes) {
        if (!this._wasRun) {
            if (axes != null && axes instanceof wpd.XYAxes) {
                let bounds = axes.getBounds();
                this._xvals = "[" + bounds.x1 + ", " + bounds.x2 + "]";
                this._ymin = bounds.y3;
                this._ymax = bounds.y4;
                this._curveWidth = 5;
            }
        }
        return {
            ymin: ["Y min", "Units", this._ymin],
            ymax: ["Y max", "Units", this._ymax],
            curveWidth: ["Curve Width", "Px", this._curveWidth]
        };
    }

    serialize() {
        return this._wasRun ? {
            algoType: "CustomIndependents",
            xvals: this._xvals,
            ymin: this._ymin,
            ymax: this._ymax,
            curveWidth: this._curveWidth
        } : null;
    }

    getXVals() {
        return this._xvals;
    }

    setXVals(str) {
        this._xvals = str;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();

        let inputParser = new wpd.InputParser();
        let parsedVals = inputParser.parse(this._xvals);
        if (parsedVals == null || !inputParser.isArray) {
            return;
        }
        let isXDate = inputParser.isDate;
        let isLogX = axes.isLogX();
        let isLogY = axes.isLogY();
        let isLogXNegative = axes.isLogXNegative();
        let isLogYNegative = axes.isLogYNegative();
        let logXFactor = isLogXNegative ? -1.0 : 1.0;
        let logYFactor = isLogYNegative ? -1.0 : 1.0;
        if (isLogXNegative) {
            parsedVals.sort((a, b) => {
                return b - a;
            });
        } else {
            parsedVals.sort((a, b) => {
                return a - b;
            });
        }
        let xmin = isXDate ? wpd.dateConverter.parse(parsedVals[0]) : parsedVals[0];
        let xmax = isXDate ? wpd.dateConverter.parse(parsedVals[parsedVals.length - 1]) : parsedVals[parsedVals.length - 1];
        let ymin = this._ymin;
        let ymax = this._ymax;

        let scaled_xmin = xmin;
        let scaled_xmax = xmax;
        let scaled_ymin = ymin;
        let scaled_ymax = ymax;

        if (isLogX) {
            scaled_xmin = Math.log10(logXFactor * scaled_xmin);
            scaled_xmax = Math.log10(logXFactor * scaled_xmax);
        }
        if (isLogY) {
            scaled_ymin = Math.log10(logYFactor * scaled_ymin);
            scaled_ymax = Math.log10(logYFactor * scaled_ymax);
        }

        // pixel distance between xmin and xmax, ymin and ymax:
        let xmin_ymin_px = axes.dataToPixel(xmin, this._ymin);
        let xmax_ymin_px = axes.dataToPixel(xmax, this._ymin);
        let xmin_ymax_px = axes.dataToPixel(xmin, this._ymax);
        let distX = Math.sqrt((xmin_ymin_px.x - xmax_ymin_px.x) * (xmin_ymin_px.x - xmax_ymin_px.x) + (xmin_ymin_px.y - xmax_ymin_px.y) * (xmin_ymin_px.y - xmax_ymin_px.y));
        let distY = Math.sqrt((xmin_ymin_px.x - xmin_ymax_px.x) * (xmin_ymin_px.x - xmin_ymax_px.x) + (xmin_ymin_px.y - xmin_ymax_px.y) * (xmin_ymin_px.y - xmin_ymax_px.y));

        // change in axes units per pixel:
        let delX = (scaled_xmax - scaled_xmin) / distX;
        let delY = (scaled_ymax - scaled_ymin) / distY;

        let imageWidth = autoDetector.imageWidth;
        let imageHeight = autoDetector.imageHeight;
        let xpoints = [];
        let ypoints = [];

        let overflowPixels = this._curveWidth > 2.0 ? this._curveWidth : 2.0;
        for (let xi = scaled_xmin - overflowPixels * delX; xi <= scaled_xmax + overflowPixels * delX; xi += delX) {
            let mean_yi = 0;
            let y_count = 0;
            let yi = delY > 0 ? scaled_ymin : scaled_ymax;
            while ((delY > 0 && yi <= scaled_ymax) || (delY < 0 && yi <= scaled_ymin)) {
                let px = axes.dataToPixel(isLogX ? (logXFactor * Math.pow(10, xi)) : xi, isLogY ? (logYFactor * Math.pow(10, yi)) : yi);
                if (px.x >= 0 && px.y >= 0 && px.x < imageWidth && px.y < imageHeight) {
                    if (autoDetector.binaryData.has(parseInt(px.y, 10) * imageWidth +
                            parseInt(px.x, 10))) {
                        mean_yi += yi;
                        y_count++;
                    }
                }
                yi += Math.abs(delY);
            }

            if (y_count > 0) {
                mean_yi /= y_count;
                xpoints.push(parseFloat(xi));
                ypoints.push(parseFloat(mean_yi));
            }
        }

        if (xpoints.length <= 0 || ypoints.length <= 0) {
            return;
        }

        let xpointsMean = [];
        let ypointsMean = [];
        if (this._curveWidth > 0) {
            let stepSize = parseInt(this._curveWidth / 2, 10);
            if (stepSize < 1) {
                stepSize = 1;
            }
            for (let ptIdx = 0; ptIdx < xpoints.length; ptIdx += stepSize) {
                let meanX = 0;
                let meanY = 0;
                let neighborCount = 0;
                let currPx = axes.dataToPixel(isLogX ? logXFactor * Math.pow(10, xpoints[ptIdx]) : xpoints[ptIdx], isLogY ? logYFactor * Math.pow(10, ypoints[ptIdx]) : ypoints[ptIdx]);
                for (let nIdx = 0; nIdx < xpoints.length; nIdx++) {
                    let nPx = axes.dataToPixel(isLogX ? logXFactor * Math.pow(10, xpoints[nIdx]) : xpoints[nIdx], isLogY ? logYFactor * Math.pow(10, ypoints[nIdx]) : ypoints[nIdx]);
                    if (Math.abs(currPx.x - nPx.x) < this._curveWidth && Math.abs(currPx.y - nPx.y) < this._curveWidth) {
                        meanX += xpoints[nIdx];
                        meanY += ypoints[nIdx];
                        neighborCount++;
                    }
                }
                meanX /= neighborCount;
                meanY /= neighborCount;
                xpointsMean.push(meanX);
                ypointsMean.push(meanY);
            }
        } else {
            xpointsMean = xpoints;
            ypointsMean = ypoints;
        }

        // Cubic spline
        let cs = wpd.cspline(xpointsMean, ypointsMean);
        if (cs == null) {
            return;
        }

        for (let ptIdx = 0; ptIdx < parsedVals.length; ptIdx++) {
            let pVal = isXDate ? wpd.dateConverter.parse(parsedVals[ptIdx]) : parsedVals[ptIdx];
            if (isNaN(pVal)) {
                continue;
            }

            let yinterp = wpd.cspline_interp(cs, isLogX ? Math.log10(logXFactor * pVal) : pVal);
            if (yinterp == null) {
                continue;
            }

            let px = axes.dataToPixel(pVal, isLogY ? logYFactor * Math.pow(10, yinterp) : yinterp);
            dataSeries.addPixel(px.x, px.y);
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.XStepWithInterpolationAlgo = class {
    constructor() {
        this._xmin = 0;
        this._xmax = 1;
        this._delx = 0.1;
        this._smoothing = 0;
        this._ymin = 0;
        this._ymax = 0;
        this._wasRun = false;
    }

    getParamList(axes) {
        if (!this._wasRun) {
            if (axes != null && axes instanceof wpd.XYAxes) {
                let bounds = axes.getBounds();
                this._xmin = bounds.x1;
                this._xmax = bounds.x2;
                if (axes.isLogX() && bounds.x1 !== 0 && bounds.x2 / bounds.x1 > 0) {
                    // on a log X axis, ΔX is a ratio between successive X values
                    this._delx = Math.pow(Math.abs(bounds.x2 / bounds.x1), 1.0 / 50.0);
                } else {
                    this._delx = (bounds.x2 - bounds.x1) / 50.0;
                }
                this._ymin = bounds.y3;
                this._ymax = bounds.y4;
                this._smoothing = 0;
            }
        }
        const isLogX = axes != null && axes instanceof wpd.XYAxes && axes.isLogX();
        return {
            xmin: ["X_min", "Units", this._xmin],
            delx: ["ΔX Step", isLogX ? "Ratio (log X)" : "Units", this._delx],
            xmax: ["X_max", "Units", this._xmax],
            ymin: ["Y_min", "Units", this._ymin],
            ymax: ["Y_max", "Units", this._ymax],
            smoothing: ["Smoothing", "% of ΔX", this._smoothing]
        };
    }

    setParams(params) {
        this._xmin = parseFloat(params.xmin);
        this._delx = parseFloat(params.delx);
        this._xmax = parseFloat(params.xmax);
        this._ymin = parseFloat(params.ymin);
        this._ymax = parseFloat(params.ymax);
        this._smoothing = parseFloat(params.smoothing);
    }

    getParams() {
        return {
            xmin: this._xmin,
            delx: this._delx,
            xmax: this._xmax,
            ymin: this._ymin,
            ymax: this._ymax,
            smoothing: this._smoothing
        };
    }

    serialize() {
        return this._wasRun ? {
                algoType: "XStepWithInterpolationAlgo",
                xmin: this._xmin,
                delx: this._delx,
                xmax: this._xmax,
                ymin: this._ymin,
                ymax: this._ymax,
                smoothing: this._smoothing
            } :
            null;
    }

    deserialize(obj) {
        this._xmin = obj.xmin;
        this._delx = obj.delx;
        this._xmax = obj.xmax;
        this._ymin = obj.ymin;
        this._ymax = obj.ymax;
        this._smoothing = obj.smoothing;
        this._wasRun = true;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        var pointsPicked = 0,
            dw = autoDetector.imageWidth,
            dh = autoDetector.imageHeight,
            xi,
            dist_y_px, dist_x_px, ii, yi, jj, mean_yi, y_count, pdata, pdata0, pdata1, xpoints = [],
            ypoints = [],
            xpoints_mean = [],
            ypoints_mean = [],
            mean_x, mean_y, delx, dely, xinterp,
            yinterp, param_width = Math.abs(this._delx * (this._smoothing / 100.0)),
            cs,
            isLogX = axes.isLogX(),
            isLogY = axes.isLogY(),
            isLogXNegative = axes.isLogXNegative(),
            isLogYNegative = axes.isLogYNegative(),
            logXFactor = isLogXNegative ? -1.0 : 1.0,
            logYFactor = isLogYNegative ? -1.0 : 1.0,
            isDateX = axes.isDate(0),
            isDateY = axes.isDate(1),
            scaled_param_xmin = this._xmin,
            scaled_param_xmax = this._xmax,
            scaled_param_ymin = this._ymin,
            scaled_param_ymax = this._ymax,
            scaled_param_width = param_width,
            scaled_param_delx = this._delx;

        dataSeries.clearAll();

        if (isLogX) {
            scaled_param_xmax = Math.log10(logXFactor * scaled_param_xmax);
            scaled_param_xmin = Math.log10(logXFactor * scaled_param_xmin);
            scaled_param_width = Math.abs(Math.log10(logXFactor * this._delx) * this._smoothing / 100.0);
            scaled_param_delx = logXFactor * Math.log10(logXFactor * scaled_param_delx);
        }
        if (isLogY) {
            scaled_param_ymin = Math.log10(logYFactor * scaled_param_ymin);
            scaled_param_ymax = Math.log10(logYFactor * scaled_param_ymax);
        }

        // Calculate pixel distance between y_min and y_max:
        pdata0 = axes.dataToPixel(this._xmin, this._ymin);
        pdata1 = axes.dataToPixel(this._xmin, this._ymax);
        dist_y_px = Math.sqrt((pdata0.x - pdata1.x) * (pdata0.x - pdata1.x) +
            (pdata0.y - pdata1.y) * (pdata0.y - pdata1.y));
        dely = (scaled_param_ymax - scaled_param_ymin) / dist_y_px;

        // Calculate pixel distance between x_min and x_max:
        pdata1 = axes.dataToPixel(this._xmax, this._ymin);
        dist_x_px = Math.sqrt((pdata0.x - pdata1.x) * (pdata0.x - pdata1.x) +
            (pdata0.y - pdata1.y) * (pdata0.y - pdata1.y));
        delx = (scaled_param_xmax - scaled_param_xmin) / dist_x_px;

        if (Math.abs(scaled_param_width / delx) > 0 && Math.abs(scaled_param_width / delx) < 1) {
            scaled_param_width = delx;
        }

        xi = delx > 0 ? scaled_param_xmin - 2 * delx : scaled_param_xmin + 2 * delx;
        while ((delx > 0 && xi <= scaled_param_xmax + 2 * delx) ||
            (delx < 0 && xi >= scaled_param_xmax - 2 * delx)) {

            mean_yi = 0;
            y_count = 0;
            yi = scaled_param_ymin;
            while ((dely > 0 && yi <= scaled_param_ymax) || (dely < 0 && yi >= scaled_param_ymax)) {
                pdata = axes.dataToPixel(isLogX ? logXFactor * Math.pow(10, xi) : xi,
                    isLogY ? logYFactor * Math.pow(10, yi) : yi);
                if (pdata.x >= 0 && pdata.y >= 0 && pdata.x < dw && pdata.y < dh) {
                    if (autoDetector.binaryData.has(parseInt(pdata.y, 10) * dw +
                            parseInt(pdata.x, 10))) {
                        mean_yi = (mean_yi * y_count + yi) / (parseFloat(y_count + 1));
                        y_count++;
                    }
                }
                yi = yi + dely;
            }

            if (y_count > 0) {
                xpoints[pointsPicked] = parseFloat(xi);
                ypoints[pointsPicked] = parseFloat(mean_yi);
                pointsPicked = pointsPicked + 1;
            }

            xi = xi + delx;
        }

        if (xpoints.length <= 0 || ypoints.length <= 0) {
            return; // kill if nothing was detected so far.
        }

        if (scaled_param_width > 0) {
            xpoints_mean = [];
            ypoints_mean = [];

            xi = xpoints[0];
            while ((delx > 0 && xi <= xpoints[xpoints.length - 1]) ||
                (delx < 0 && xi >= xpoints[xpoints.length - 1])) {
                mean_x = 0;
                mean_y = 0;
                y_count = 0;
                for (ii = 0; ii < xpoints.length; ii++) {
                    if (xpoints[ii] <= xi + scaled_param_width &&
                        xpoints[ii] >= xi - scaled_param_width) {
                        mean_x = (mean_x * y_count + xpoints[ii]) / parseFloat(y_count + 1);
                        mean_y = (mean_y * y_count + ypoints[ii]) / parseFloat(y_count + 1);
                        y_count++;
                    }
                }

                if (y_count > 0) {
                    xpoints_mean[xpoints_mean.length] = mean_x;
                    ypoints_mean[ypoints_mean.length] = mean_y;
                }

                // on a log X axis, step through log space like xpoints are
                const stepWidth = isLogX ? Math.abs(scaled_param_width) : param_width;
                if (delx > 0) {
                    xi = xi + stepWidth;
                } else {
                    xi = xi - stepWidth;
                }
            }

        } else {
            xpoints_mean = xpoints;
            ypoints_mean = ypoints;
        }

        if (xpoints_mean.length <= 0 || ypoints_mean.length <= 0) {
            return;
        }

        xinterp = [];
        ii = 0;
        xi = scaled_param_xmin;

        // the step must move from X_min towards X_max, otherwise the loop
        // below never ends. On a log X axis the step is log10(ΔX), so this
        // also rejects ΔX <= 1 there.
        if (!isFinite(scaled_param_delx) || scaled_param_delx === 0 ||
            (delx < 0 && scaled_param_delx > 0) || (delx > 0 && scaled_param_delx < 0)) {
            return;
        }

        while ((delx > 0 && xi <= scaled_param_xmax) || (delx < 0 && xi >= scaled_param_xmax)) {
            xinterp[ii] = xi;
            ii++;
            xi = xi + scaled_param_delx;
        }

        if (delx < 0) {
            xpoints_mean = xpoints_mean.reverse();
            ypoints_mean = ypoints_mean.reverse();
        }

        // Cubic spline interpolation:
        cs = wpd.cspline(xpoints_mean, ypoints_mean);
        if (cs != null) {
            yinterp = [];
            for (ii = 0; ii < xinterp.length; ++ii) {
                if (!isNaN(xinterp[ii])) {
                    yinterp[ii] = wpd.cspline_interp(cs, xinterp[ii]);
                    if (yinterp[ii] !== null) {
                        pdata = axes.dataToPixel(isLogX ? logXFactor * Math.pow(10, xinterp[ii]) : xinterp[ii],
                            isLogY ? logYFactor * Math.pow(10, yinterp[ii]) : yinterp[ii]);
                        dataSeries.addPixel(pdata.x, pdata.y);
                    }
                }
            }
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.TemplateMatcherAlgo = class {
    constructor() {
        this._wasRun = false;
        this._matchThreshold = 0.5;
        this._lastTemplate = null;
        this._oncompleteCallback = null;
        this._worker = null;
        this._seedPixel = {
            x: 0,
            y: 0
        };
    }

    getParamList(axes) {
        return {
            matchThreshold: ["Match Threshold", "Units", this._matchThreshold]
        }
    }

    setParams(params) {
        this._matchThreshold = parseFloat(params.matchThreshold);
    }

    setSeedPixel(seedPx) {
        this._seedPixel = {
            x: parseInt(seedPx.x, 10),
            y: parseInt(seedPx.y, 10)
        };
    }

    serialize() {
        return this._wasRun ? {
            algoType: "TemplateMatcherAlgo",
            matchThreshold: this._matchThreshold,
            lastTemplate: this._lastTemplate
        } : null;
    }

    setOnCompleteCallback(fn) {
        this._oncompleteCallback = fn;
    }

    deserialize(obj) {
        this._wasRun = true;
        this._matchThreshold = obj.matchThreshold;
        this._lastTemplate = obj.lastTemplate;
    }

    run(autoDetector, dataSeries, axes, imageData) {
        this._wasRun = true;
        dataSeries.clearAll();

        if (axes.dataPointsHaveLabels) {
            const mkeys = dataSeries.getMetadataKeys();
            if (mkeys == null || mkeys[0] !== 'label') {
                dataSeries.setMetadataKeys(['label']);
            }
        }

        // extract template based on seed pixel or bounding box
        let templ = null;
        if (this._lastTemplate != null) {
            templ = this.extractTemplateFromBBox(autoDetector, this._lastTemplate.originalBoundingBox);
        } else {
            templ = this.extractTemplate(autoDetector);
        }
        if (templ == null) {
            console.log("empty search template!");
            return;
        }

        const xOffset = -(templ.boundingBox.xmin + templ.boundingBox.xmax) / 2.0 + (templ.originalBoundingBox.xmin + templ.originalBoundingBox.xmax) / 2.0;
        const yOffset = -(templ.boundingBox.ymin + templ.boundingBox.ymax) / 2.0 + (templ.originalBoundingBox.ymin + templ.originalBoundingBox.ymax) / 2.0;
        // match this template
        this.cancel();
        this._worker = new Worker("javascript/core/point_detection/templateMatcherWorker.js");
        this._worker.postMessage({
            templ: templ,
            matchThreshold: this._matchThreshold,
            binaryData: autoDetector.binaryData,
            imageWidth: autoDetector.imageWidth,
            imageHeight: autoDetector.imageHeight,
        });
        this._worker.onmessage = (msg) => {
            const matches = msg.data;
            if (matches == null) {
                return;
            }
            if (matches.length > 0) {
                let matchIdx = 0;
                for (let match of matches) {
                    if (axes.dataPointsHaveLabels) {
                        dataSeries.addPixel(match[0] + xOffset, match[1] + yOffset, {
                            "label": "Bar" + matchIdx
                        });
                    } else {
                        dataSeries.addPixel(match[0] + xOffset, match[1] + yOffset);
                    }
                    matchIdx++;
                }
            }
            if (this._oncompleteCallback != null) {
                this._oncompleteCallback();
            }
        }
    }

    cancel() {
        if (this._worker != null) {
            this._worker.terminate();
        }
    }

    xy2idx(x, y) {
        return y * this.imageWidth + x;
    }

    inBounds(x, y) {
        if (x >= 0 && x < this.imageWidth && y >= 0 && y < this.imageHeight) {
            return true;
        }
        return false;
    }

    hasBoundary(seedPx, searchPx) {
        for (let x = seedPx.x - searchPx; x < seedPx.x + searchPx; x++) {
            let ymin = seedPx.y - searchPx;
            if (this.inBounds(x, ymin)) {
                if (this.binaryData.has(this.xy2idx(x, ymin))) {
                    return false;
                }
            }
            let ymax = seedPx.y + searchPx;
            if (this.inBounds(x, ymax)) {
                if (this.binaryData.has(this.xy2idx(x, ymax))) {
                    return false;
                }
            }
        }

        for (let y = seedPx.y - searchPx; y < seedPx.y + searchPx; y++) {
            let xmin = seedPx.x - searchPx;
            if (this.inBounds(xmin, y)) {
                if (this.binaryData.has(this.xy2idx(xmin, y))) {
                    return false;
                }
            }
            let xmax = seedPx.x + searchPx;
            if (this.inBounds(xmax, y)) {
                if (this.binaryData.has(this.xy2idx(xmax, y))) {
                    return false;
                }
            }
        }
        return true;
    }

    isEmpty(seedPx, searchPx) {
        for (let x = seedPx.x - searchPx; x < seedPx.x + searchPx; x++) {
            for (let y = seedPx.y - searchPx; y < seedPx.y + searchPx; y++) {
                if (this.inBounds(x, y)) {
                    if (this.binaryData.has(this.xy2idx(x, y))) {
                        return false;
                    }
                }
            }
        }
        return true;
    }

    getBBoxData(bbox) {
        let data = new Set();
        let w = bbox.xmax - bbox.xmin;
        for (let y = bbox.ymin; y < bbox.ymax; y++) {
            for (let x = bbox.xmin; x < bbox.xmax; x++) {
                if (this.inBounds(x, y)) {
                    let i = y * this.imageWidth + x;
                    if (this.binaryData.has(i)) {
                        let bi = (y - bbox.ymin) * w + (x - bbox.xmin);
                        data.add(bi);
                    }
                }
            }
        }
        return data;
    }

    squeezeTemplate(bbox) {
        let newBBox = {
            xmin: bbox.xmin,
            xmax: bbox.xmax,
            ymin: bbox.ymin,
            ymax: bbox.ymax
        };

        // find xmin
        let hit = false;
        while (!hit) {
            for (let y = bbox.ymin; y < bbox.ymax; y++) {
                if (this.inBounds(newBBox.xmin, y)) {
                    if (this.binaryData.has(this.xy2idx(newBBox.xmin, y))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.xmin += 1;
            }
        }

        // find xmax
        hit = false;
        while (!hit) {
            for (let y = bbox.ymin; y < bbox.ymax; y++) {
                if (this.inBounds(newBBox.xmax, y)) {
                    if (this.binaryData.has(this.xy2idx(newBBox.xmax, y))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.xmax -= 1;
            }
        }

        // find ymin
        hit = false;
        while (!hit) {
            for (let x = newBBox.xmin; x < newBBox.xmax; x++) {
                if (this.inBounds(x, newBBox.ymin)) {
                    if (this.binaryData.has(this.xy2idx(x, newBBox.ymin))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.ymin += 1;
            }
        }

        // find ymax
        hit = false;
        while (!hit) {
            for (let x = newBBox.xmin; x < newBBox.xmax; x++) {
                if (this.inBounds(x, newBBox.ymax)) {
                    if (this.binaryData.has(this.xy2idx(x, newBBox.ymax))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                newBBox.ymax -= 1;
            }
        }
        return newBBox;
    }

    extractTemplate(autoDetector) {
        this.imageWidth = autoDetector.imageWidth;
        this.imageHeight = autoDetector.imageHeight;
        this.binaryData = autoDetector.binaryData;
        this._lastTemplate = null;
        let maxBound = 0;
        let foundTemplateBounds = false;
        let emptyStart = false;
        // todo: if started empty, then find nearest non-empty pixel
        for (let searchPx = 3; searchPx < this.imageWidth / 2; searchPx++) {
            if (this.isEmpty(this._seedPixel, searchPx)) {
                emptyStart = true;
                continue;
            }
            // todo: if started off empty then relocate _seedPixel to fist detection?
            if (this.hasBoundary(this._seedPixel, searchPx)) {
                foundTemplateBounds = true;
                maxBound = searchPx;
                break;
            }
        }
        if (foundTemplateBounds) {
            // todo: squeeze template
            let bbox = {
                xmin: this._seedPixel.x - maxBound,
                xmax: this._seedPixel.x + maxBound,
                ymin: this._seedPixel.y - maxBound,
                ymax: this._seedPixel.y + maxBound
            };
            let newBbox = this.squeezeTemplate(bbox);
            // add some breathing room
            const templBuffer = 2;
            newBbox.xmin -= templBuffer;
            newBbox.xmax += templBuffer;
            newBbox.ymin -= templBuffer;
            newBbox.ymax += templBuffer;

            let origBBox = {
                xmin: newBbox.xmin + 0.5,
                ymin: newBbox.ymin + 0.5,
                xmax: newBbox.xmax - 0.5,
                ymax: newBbox.ymax - 0.5,
            }
            let templ = {
                seedPixel: this._seedPixel,
                boundingBox: newBbox,
                originalBoundingBox: origBBox,
                data: this.getBBoxData(newBbox)
            };
            this._lastTemplate = templ;
            return templ;
        } else {
            console.log("template bounds not found!")
            return null;
        }
    }

    extractTemplateFromBBox(autoDetector, bbox) {
        this.imageWidth = autoDetector.imageWidth;
        this.imageHeight = autoDetector.imageHeight;
        this.binaryData = autoDetector.binaryData;
        this._seedPixel = {
            x: parseInt((bbox.xmin + bbox.xmax) / 2, 10),
            y: parseInt((bbox.ymin + bbox.ymax) / 2, 10),
        };
        // input bbox has floating pts, need to convert to int
        const intBbox = {
            xmin: parseInt(bbox.xmin, 10),
            ymin: parseInt(bbox.ymin, 10),
            xmax: parseInt(bbox.xmax + 1, 10),
            ymax: parseInt(bbox.ymax + 1, 10),
        };
        let templ = {
            seedPixel: this._seedPixel,
            boundingBox: intBbox,
            originalBoundingBox: bbox,
            data: this.getBBoxData(intBbox),
        };
        this._lastTemplate = templ;
        return templ;
    }

    getLastTemplate() {
        return this._lastTemplate;
    }

    matchTemplate(templ, autoDetector) {

        this.imageWidth = autoDetector.imageWidth;
        this.imageHeight = autoDetector.imageHeight;
        this.binaryData = autoDetector.binaryData;

        let templData = templ.data;
        if (templData == null) {
            return null;
        }
        let w = templ.boundingBox.xmax - templ.boundingBox.xmin;
        let h = templ.boundingBox.ymax - templ.boundingBox.ymin;
        if (w <= 0 || h <= 0) {
            console.log("matchTemplate: invalid bounding box for template", templ);
            return null;
        }

        let matches = [];
        for (let x = 0; x < this.imageWidth; x++) {
            for (let y = 0; y < this.imageHeight; y++) {
                let sampleBbox = {
                    xmin: x,
                    ymin: y,
                    xmax: x + w,
                    ymax: y + h
                };
                let sampleData = this.getBBoxData(sampleBbox);
                if (sampleData.size === 0 || sampleData.size < templData.size / 2) {
                    continue;
                }
                let score = this.getMatchScore(templData, sampleData, w, h);
                if (score > this._matchThreshold) {
                    matches.push([x + w / 2, y + h / 2, score, false]);
                }
            }
        }

        // filter matches - find the largest score in (w,h)
        let filteredMatches = [];
        let filteredSet = new Set();
        for (let m of matches) {
            if (m[3] === true) { // point was already considered
                continue;
            }
            let x = m[0];
            let y = m[1];
            let maxScore = m[2];
            m[3] = true;
            let xf = x;
            let yf = y;
            for (let mtest of matches) {
                let xt = mtest[0];
                let yt = mtest[1];
                let scoret = mtest[2];
                if (Math.abs(x - xt) < w / 2 && (Math.abs(y - yt) < h / 2)) {
                    if (scoret > maxScore) {
                        maxScore = scoret;
                        xf = xt;
                        yf = yt;
                    }
                    mtest[3] = true;
                }
            }
            // add to filtered list only if it's never been added
            let i = yf * this.imageWidth + xf;
            if (!filteredSet.has(i)) {
                filteredSet.add(i);
                filteredMatches.push([xf, yf, maxScore]);
            }
        }
        return filteredMatches;
    }
}
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.BarAxes = (function() {
    var AxesObj = function() {
        // Throughout this code, it is assumed that "y" is the continuous axes and "x" is
        // the discrete axes. In practice, this shouldn't matter even if the orientation
        // is different.
        var isCalibrated = false,
            isLogScale = false,
            isRotatedAxes = false,
            metadata = {},
            x1, y1, x2, y2, p1, p2,
            orientation;

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.calibration = null;

        this.calibrate = function(calibration, isLog, isRotated) {
            this.calibration = calibration;
            isCalibrated = false;
            const cp1 = calibration.getPoint(0),
                cp2 = calibration.getPoint(1);

            x1 = cp1.px;
            y1 = cp1.py;
            x2 = cp2.px;
            y2 = cp2.py;
            p1 = parseFloat(cp1.dy);
            p2 = parseFloat(cp2.dy);

            if (isNaN(p1) || isNaN(p2)) {
                return false;
            }

            if (isLog) {
                if (!(p1 > 0 && p2 > 0)) {
                    // log scale needs positive calibration values
                    return false;
                }
                isLogScale = true;
                p1 = Math.log(p1) / Math.log(10);
                p2 = Math.log(p2) / Math.log(10);
            } else {
                isLogScale = false;
            }

            orientation = this.calculateOrientation();
            isRotatedAxes = isRotated;

            if (!isRotated) {
                // ignore rotation and assume axes is precisely vertical or horizontal
                if (orientation.axes == 'Y') {
                    x2 = x1;
                } else {
                    y2 = y1;
                }
                // recalculate orientation:
                orientation = this.calculateOrientation();
            }

            isCalibrated = true;
            return true;
        };

        this.pixelToData = function(pxi, pyi) {
            let data = [],
                c_c2 = ((pyi - y1) * (y2 - y1) + (x2 - x1) * (pxi - x1)) /
                ((y2 - y1) * (y2 - y1) + (x2 - x1) * (x2 - x1));
            // We could return X pixel value (or Y, depending on orientation) but that's not very
            // useful. For now, just return the bar value. That's it.
            data[0] = (p2 - p1) * c_c2 + p1;
            if (isLogScale) {
                data[0] = Math.pow(10, data[0]);
            }
            return data;
        };

        this.dataToPixel = function(x, y) {
            // not implemented yet
            return {
                x: 0,
                y: 0
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            const dataVal = this.pixelToData(pxi, pyi);
            return dataVal[0].toExponential(4);
        };

        this.isLog = function() {
            return isLogScale;
        };

        this.isRotated = function() {
            return isRotatedAxes;
        }

        this.dataPointsHaveLabels = true;

        this.dataPointsLabelPrefix = 'Bar';

        this.calculateOrientation = function() { // Used by auto-extract algo to switch orientation.
            let orientationAngle = wpd.taninverse(-(y2 - y1), x2 - x1) * 180 / Math.PI,
                orientation = {
                    axes: 'Y',
                    direction: 'increasing',
                    angle: orientationAngle
                },
                tol = 30; // degrees.

            if (Math.abs(orientationAngle - 90) < tol) {
                orientation.axes = 'Y';
                orientation.direction = 'increasing';
            } else if (Math.abs(orientationAngle - 270) < tol) {
                orientation.axes = 'Y';
                orientation.direction = 'decreasing';
            } else if (Math.abs(orientationAngle - 0) < tol ||
                Math.abs(orientationAngle - 360) < tol) {
                orientation.axes = 'X';
                orientation.direction = 'increasing';
            } else if (Math.abs(orientationAngle - 180) < tol) {
                orientation.axes = 'X';
                orientation.direction = 'decreasing';
            }

            return orientation;

        };

        this.getOrientation = function() {
            return orientation;
        };

        this.getMetadata = function() {
            // deep clone
            return JSON.parse(JSON.stringify(metadata));
        };

        this.setMetadata = function(obj) {
            // deep clone
            metadata = JSON.parse(JSON.stringify(obj));
        };

        this.name = "Bar";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 2;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['Label', 'Y'];
    };

    return AxesObj;
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.CircularChartRecorderAxes = class {
    isCalibrated() {
        return false;
    }

    xChart = 0;
    yChart = 0;

    xPen = 0;
    yPen = 0;
    rPen = 0;
    rMax = 0;
    rMin = 0;
    rMinPx = 0;
    rMaxPx = 0;

    chartToPenDist = 0;
    thetac0 = 0;
    thetaStartOffset = 0;
    timeFormat = null;
    time0 = 0;
    timeMax = 0;
    tStart = null;
    tEnd = null;
    rotationDirection = 'anticlockwise';
    rotationTime = 'week';

    calibrate(calib, startTimeInput, rotationTime, rotationDirection) {

        let cp0 = calib.getPoint(0);
        let cp1 = calib.getPoint(1);
        let cp2 = calib.getPoint(2);
        let cp3 = calib.getPoint(3);
        let cp4 = calib.getPoint(4);

        let ip = new wpd.InputParser();
        let t0 = cp0.dx;
        this.time0 = ip.parse(t0);
        if (ip.isDate) {
            this.timeFormat = ip.formatting;
        }
        let date0 = new Date(this.time0);
        this.tStart = ip.parse(startTimeInput);
        let dateEnd = new Date(this.tStart);

        if (rotationTime === "week") {
            this.timeMax = parseFloat(date0.setDate(date0.getDate() + 7));
            this.tEnd = parseFloat(dateEnd.setDate(dateEnd.getDate() + 7));
        } else if (rotationTime === "day") {
            this.timeMax = parseFloat(date0.setHours(date0.getHours() + 24));
            this.tEnd = parseFloat(dateEnd.setHours(dateEnd.getHours() + 24));
        }

        let r0 = cp0.dy;
        let r2 = cp2.dy;

        let penArcPts = [
            [cp0.px, cp0.py],
            [cp1.px, cp1.py],
            [cp2.px, cp2.py],
        ];
        let penCircle = wpd.getCircleFrom3Pts(penArcPts);

        let chartArcPts = [
            [cp2.px, cp2.py],
            [cp3.px, cp3.py],
            [cp4.px, cp4.py],
        ];
        let chartCircle = wpd.getCircleFrom3Pts(chartArcPts);

        this.thetac0 = wpd.taninverse(penCircle.y0 - chartCircle.y0, penCircle.x0 - chartCircle.x0) * 180.0 / Math.PI;

        // find offset for tStart:
        this.thetaStartOffset = 360.0 * (this.tStart - this.time0) / (this.timeMax - this.time0);

        this.xChart = chartCircle.x0;
        this.yChart = chartCircle.y0;
        this.xPen = penCircle.x0;
        this.yPen = penCircle.y0;
        this.rPen = penCircle.radius;
        this.rMin = r0;
        this.rMax = r2;
        this.rMinPx = wpd.dist2d(cp0.px, cp0.py, chartCircle.x0, chartCircle.y0);
        this.rMaxPx = wpd.dist2d(cp2.px, cp2.py, chartCircle.x0, chartCircle.y0);
        this.chartToPenDist = wpd.dist2d(chartCircle.x0, chartCircle.y0, penCircle.x0, penCircle.y0);
        this.rotationDirection = rotationDirection;
        this.rotationTime = rotationTime;
        this.calibration = calib;

        return true;
    }

    pixelToData(pxi, pyi) {
        let data = [0, 1];

        let rPx = wpd.dist2d(pxi, pyi, this.xChart, this.yChart);

        // calc range
        let r = (this.rMax - this.rMin) * (rPx - this.rMinPx) / (this.rMaxPx - this.rMinPx) + this.rMin;

        // calc time angle
        let thetap = wpd.taninverse(pyi - this.yChart, pxi - this.xChart);
        let alpha = Math.acos((this.chartToPenDist * this.chartToPenDist + rPx * rPx - this.rPen * this.rPen) / (2.0 * this.chartToPenDist * rPx));
        let timeVal = 0;
        if (this.rotationDirection === 'anticlockwise') {
            let thetac = thetap + alpha;
            let thetacDeg = wpd.normalizeAngleDeg(thetac * 180.0 / Math.PI);
            timeVal = (this.tEnd - this.tStart) * (wpd.normalizeAngleDeg(thetacDeg - this.thetac0 - this.thetaStartOffset)) / 360.0 + this.tStart;
        } else if (this.rotationDirection === 'clockwise') {
            let thetac = thetap - alpha;
            let thetacDeg = wpd.normalizeAngleDeg(thetac * 180.0 / Math.PI);
            timeVal = (this.tEnd - this.tStart) * (wpd.normalizeAngleDeg(-(thetacDeg - this.thetac0) - this.thetaStartOffset)) / 360.0 + this.tStart;
        }
        data[0] = timeVal;
        data[1] = r;

        return data;
    }

    dataToPixel(t, r) {
        // calc thetac

        // calc range

        // calc coords

        return {
            "x": 0,
            "y": 0
        };
    }

    pixelToLiveString(pxi, pyi) {
        let dataVal = this.pixelToData(pxi, pyi);
        if (this.timeFormat == null) {
            return "calibration error!";
        }
        let timeStr = wpd.dateConverter.formatDateNumber(dataVal[0], this.timeFormat);
        return timeStr + ', ' + dataVal[1].toExponential(4);
    }

    name = "Circular Chart";
    calibration = null;
    _metadata = {};

    getStartTime() {
        if (this.timeFormat == null || this.tStart == null) {
            return null;
        }
        return wpd.dateConverter.formatDateNumber(this.tStart, this.timeFormat);
    }

    getRotationTime() {
        return this.rotationTime;
    }

    getRotationDirection() {
        return this.rotationDirection;
    }

    getTimeFormat() {
        return this.timeFormat;
    }

    getInitialDateFormat(col) {
        if (col == 0) {
            return this.timeFormat;
        }
        return null;
    }

    isDate(col) {
        return (col === 0) ? true : false;
    }

    getMetadata() {
        // deep clone
        return JSON.parse(JSON.stringify(this._metadata));
    };

    setMetadata(obj) {
        // deep clone
        this._metadata = JSON.parse(JSON.stringify(obj));
    };

    numCalibrationPointsRequired() {
        return 5;
    }

    getDimensions() {
        return 2;
    }

    getAxesLabels() {
        return ['Time', 'Magnitude'];
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.ImageAxes = (function() {
    var AxesObj = function() {
        let metadata = {};

        this.isCalibrated = function() {
            return true;
        };

        this.calibrate = function() {
            return true;
        };

        this.pixelToData = function(pxi, pyi) {
            var data = [pxi, pyi];
            return data;
        };

        this.dataToPixel = function(x, y) {
            return {
                x: x,
                y: y
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            var dataVal = this.pixelToData(pxi, pyi);
            return dataVal[0].toFixed(2) + ', ' + dataVal[1].toFixed(2);
        };

        this.getMetadata = function() {
            // deep clone
            return JSON.parse(JSON.stringify(metadata));
        };

        this.setMetadata = function(obj) {
            // deep clone
            metadata = JSON.parse(JSON.stringify(obj));
        };

        this.name = "Image";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 0;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['X', 'Y'];
    };

    return AxesObj;
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.MapAxes = (function() {
    var AxesObj = function() {
        var isCalibrated = false,

            metadata = {},

            scaleLength, scaleUnits, dist, originLocation, imageHeight,

            processCalibration = function(cal, scale_length, scale_units, origin_location, image_height) {
                var cp0 = cal.getPoint(0),
                    cp1 = cal.getPoint(1);
                dist = Math.sqrt((cp0.px - cp1.px) * (cp0.px - cp1.px) +
                    (cp0.py - cp1.py) * (cp0.py - cp1.py));
                scaleLength = parseFloat(scale_length);
                scaleUnits = scale_units;
                originLocation = origin_location != null ? origin_location : "top-left";
                imageHeight = parseFloat(image_height);
                return true;
            };

        this.calibration = null;

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.calibrate = function(calib, scale_length, scale_units, origin_location, image_height) {
            this.calibration = calib;
            isCalibrated = processCalibration(calib, scale_length, scale_units, origin_location, image_height);
            return isCalibrated;
        };

        this.pixelToData = function(pxi, pyi) {
            var data = [];
            data[0] = pxi * scaleLength / dist;
            if (originLocation === "top-left") {
                data[1] = pyi * scaleLength / dist;
            } else if (originLocation === "bottom-left") {
                data[1] = (imageHeight - pyi - 1) * scaleLength / dist;
            }
            return data;
        };

        this.pixelToDataDistance = function(distancePx) {
            return distancePx * scaleLength / dist;
        };

        this.pixelToDataArea = function(
            areaPx) {
            return areaPx * scaleLength * scaleLength / (dist * dist);
        };

        this.dataToPixel = function(a, b, c) {
            return {
                x: 0,
                y: 0
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            var dataVal = this.pixelToData(pxi, pyi);
            return dataVal[0].toExponential(4) + ', ' + dataVal[1].toExponential(4);
        };

        this.getScaleLength = function() {
            return scaleLength;
        };

        this.getUnits = function() {
            return scaleUnits;
        };

        this.getOriginLocation = function() {
            return originLocation;
        };

        this.getImageHeight = function() {
            return imageHeight;
        };

        this.getMetadata = function() {
            // deep clone
            return JSON.parse(JSON.stringify(metadata));
        };

        this.setMetadata = function(obj) {
            // deep clone
            metadata = JSON.parse(JSON.stringify(obj));
        };

        this.name = "Map";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 2;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['X', 'Y'];
    };

    return AxesObj;
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.PolarAxes = (function() {
    var AxesObj = function() {
        var isCalibrated = false,
            isDegrees = false,
            isClockwise = false,
            isLog = false,

            metadata = {},

            x0, y0, x1, y1, x2, y2, r1, theta1, r2, theta2, dist10, dist20, dist12, phi0, alpha0;

        let processCalibration = function(cal, is_degrees, is_clockwise, is_log_r) {
            const cp0 = cal.getPoint(0),
                cp1 = cal.getPoint(1),
                cp2 = cal.getPoint(2);
            x0 = cp0.px;
            y0 = cp0.py;
            x1 = cp1.px;
            y1 = cp1.py;
            x2 = cp2.px;
            y2 = cp2.py;

            r1 = cp1.dx;
            theta1 = cp1.dy;

            r2 = cp2.dx;
            theta2 = cp2.dy;

            isDegrees = is_degrees;
            isClockwise = is_clockwise;

            if (isDegrees === true) { // if degrees
                theta1 = (Math.PI / 180.0) * theta1;
                theta2 = (Math.PI / 180.0) * theta2;
            }

            if (is_log_r) {
                if (!(parseFloat(r1) > 0 && parseFloat(r2) > 0)) {
                    // log scale needs positive radii
                    return false;
                }
                isLog = true;
                r1 = Math.log(r1) / Math.log(10);
                r2 = Math.log(r2) / Math.log(10);
            } else {
                isLog = false;
            }

            // Distance between 1 and 0.
            dist10 = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));

            // Distance between 2 and 0
            dist20 = Math.sqrt((x2 - x0) * (x2 - x0) + (y2 - y0) * (y2 - y0));

            // Radial Distance between 1 and 2.
            dist12 = dist20 - dist10;

            phi0 = wpd.taninverse(-(y1 - y0), x1 - x0);

            if (isClockwise) {
                alpha0 = phi0 + theta1;
            } else {
                alpha0 = phi0 - theta1;
            }

            return true;
        };

        this.calibration = null;

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.calibrate = function(calib, is_degrees, is_clockwise, is_log_r) {
            this.calibration = calib;
            isCalibrated = processCalibration(calib, is_degrees, is_clockwise, is_log_r);
            return isCalibrated;
        };

        this.isThetaDegrees = function() {
            return isDegrees;
        };

        this.isThetaClockwise = function() {
            return isClockwise;
        };

        this.isRadialLog = function() {
            return isLog;
        };

        this.pixelToData = function(pxi, pyi) {
            let data = [],
                rp, thetap;

            let xp = parseFloat(pxi);
            let yp = parseFloat(pyi);

            rp = ((r2 - r1) / dist12) *
                (Math.sqrt((xp - x0) * (xp - x0) + (yp - y0) * (yp - y0)) - dist10) +
                r1;

            if (isClockwise) {
                thetap = alpha0 - wpd.taninverse(-(yp - y0), xp - x0);
            } else {
                thetap = wpd.taninverse(-(yp - y0), xp - x0) - alpha0;
            }

            if (thetap < 0) {
                thetap = thetap + 2 * Math.PI;
            }

            if (isDegrees === true) {
                thetap = 180.0 * thetap / Math.PI;
            }

            if (isLog) {
                rp = Math.pow(10, rp);
            }

            data[0] = rp;
            data[1] = thetap;

            return data;
        };

        this.dataToPixel = function(r, theta) {
            return {
                x: 0,
                y: 0
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            const dataVal = this.pixelToData(pxi, pyi);
            return dataVal[0].toExponential(4) + ', ' + dataVal[1].toExponential(4);
        };

        this.getMetadata = function() {
            // deep clone
            return JSON.parse(JSON.stringify(metadata));
        };

        this.setMetadata = function(obj) {
            // deep clone
            metadata = JSON.parse(JSON.stringify(obj));
        };

        this.name = "Polar";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 3;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['r', 'θ'];
    };

    return AxesObj;
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.TernaryAxes = (function() {
    var AxesObj = function() {
        var isCalibrated = false,

            metadata = {},

            x0, y0, x1, y1, x2, y2, L, phi0, root3, isRange0to100, isOrientationNormal,

            processCalibration = function(cal, range100, is_normal) {
                const cp0 = cal.getPoint(0),
                    cp1 = cal.getPoint(1),
                    cp2 = cal.getPoint(2);

                x0 = cp0.px;
                y0 = cp0.py;
                x1 = cp1.px;
                y1 = cp1.py;
                x2 = cp2.px;
                y2 = cp2.py;

                L = Math.sqrt((x0 - x1) * (x0 - x1) + (y0 - y1) * (y0 - y1));

                phi0 = wpd.taninverse(-(y1 - y0), x1 - x0);

                root3 = Math.sqrt(3);

                isRange0to100 = range100;

                isOrientationNormal = is_normal;

                return true;
            };

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.calibration = null;

        this.calibrate = function(calib, range100, is_normal) {
            this.calibration = calib;
            isCalibrated = processCalibration(calib, range100, is_normal);
            return isCalibrated;
        };

        this.isRange100 = function() {
            return isRange0to100;
        };

        this.isNormalOrientation = function() {
            return isOrientationNormal;
        };

        this.pixelToData = function(pxi, pyi) {
            let data = [],
                rp, thetap, xx, yy, ap, bp, cp, bpt;

            let xp = parseFloat(pxi);
            let yp = parseFloat(pyi);

            rp = Math.sqrt((xp - x0) * (xp - x0) + (yp - y0) * (yp - y0));

            thetap = wpd.taninverse(-(yp - y0), xp - x0) - phi0;

            xx = (rp * Math.cos(thetap)) / L;
            yy = (rp * Math.sin(thetap)) / L;

            ap = 1.0 - xx - yy / root3;
            bp = xx - yy / root3;
            cp = 2.0 * yy / root3;

            if (isOrientationNormal == false) {
                // reverse axes orientation
                bpt = bp;
                bp = ap;
                ap = cp;
                cp = bpt;
            }

            if (isRange0to100 == true) {
                ap = ap * 100;
                bp = bp * 100;
                cp = cp * 100;
            }

            data[0] = ap;
            data[1] = bp;
            data[2] = cp;
            return data;
        };

        this.dataToPixel = function(a, b, c) {
            return {
                x: 0,
                y: 0
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            const dataVal = this.pixelToData(pxi, pyi);
            return dataVal[0].toExponential(4) + ', ' + dataVal[1].toExponential(4) + ', ' +
                dataVal[2].toExponential(4);
        };

        this.getMetadata = function() {
            // deep clone
            return JSON.parse(JSON.stringify(metadata));
        };

        this.setMetadata = function(obj) {
            // deep clone
            metadata = JSON.parse(JSON.stringify(obj));
        };

        this.name = "Ternary";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 3;
    };

    AxesObj.prototype.getDimensions = function() {
        return 3;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['a', 'b', 'c'];
    };

    return AxesObj;
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.XYAxes = (function() {
    var AxesObj = function() {
        var calibration, isCalibrated = false,
            isLogScaleX = false,
            isLogScaleY = false,
            isLogScaleXNegative = false,
            isLogScaleYNegative = false,

            isXDate = false,
            isYDate = false,
            noRotation = false,

            metadata = {},

            initialFormattingX, initialFormattingY,

            x1, x2, x3, x4, y1, y2, y3, y4, xmin, xmax, ymin, ymax,
            a_mat = [0, 0, 0, 0],
            a_inv_mat = [0, 0, 0, 0],
            c_vec = [0, 0],

            processCalibration = function(cal, isLogX, isLogY, noRotationCorrection) {
                if (cal.getCount() < 4) {
                    return false;
                }

                let cp1 = cal.getPoint(0),
                    cp2 = cal.getPoint(1),
                    cp3 = cal.getPoint(2),
                    cp4 = cal.getPoint(3),
                    ip = new wpd.InputParser(),
                    dat_mat, pix_mat;

                x1 = cp1.px;
                y1 = cp1.py;
                x2 = cp2.px;
                y2 = cp2.py;
                x3 = cp3.px;
                y3 = cp3.py;
                x4 = cp4.px;
                y4 = cp4.py;

                xmin = cp1.dx;
                xmax = cp2.dx;
                ymin = cp3.dy;
                ymax = cp4.dy;

                // Check for dates, validity etc.

                // Validate X-Axes:
                xmin = ip.parse(xmin);
                if (!ip.isValid) {
                    return false;
                }
                isXDate = ip.isDate;
                xmax = ip.parse(xmax);
                if (!ip.isValid || (ip.isDate != isXDate)) {
                    return false;
                }
                initialFormattingX = ip.formatting;

                // Validate Y-Axes:
                ymin = ip.parse(ymin);
                if (!ip.isValid) {
                    return false;
                }
                isYDate = ip.isDate;
                ymax = ip.parse(ymax);
                if (!ip.isValid || (ip.isDate != isYDate)) {
                    return false;
                }
                initialFormattingY = ip.formatting;

                // log scales need both calibration values to be non-zero
                // and of the same sign, otherwise the result is NaN/Infinity
                const isValidLogRange = (a, b) => (a > 0 && b > 0) || (a < 0 && b < 0);
                if ((isLogX === true && !isValidLogRange(xmin, xmax)) ||
                    (isLogY === true && !isValidLogRange(ymin, ymax))) {
                    return false;
                }

                isLogScaleX = isLogX;
                isLogScaleY = isLogY;
                // reset in case this axes was previously calibrated with negative values
                isLogScaleXNegative = false;
                isLogScaleYNegative = false;
                noRotation = noRotationCorrection;

                // If x-axis is log scale
                if (isLogScaleX === true) {
                    if (xmin < 0 && xmax < 0) {
                        isLogScaleXNegative = true;
                        xmin = Math.log(-xmin) / Math.log(10);
                        xmax = Math.log(-xmax) / Math.log(10);
                    } else {
                        xmin = Math.log(xmin) / Math.log(10);
                        xmax = Math.log(xmax) / Math.log(10);
                    }
                }

                // If y-axis is log scale
                if (isLogScaleY === true) {
                    if (ymin < 0 && ymax < 0) {
                        isLogScaleYNegative = true;
                        ymin = Math.log(-ymin) / Math.log(10);
                        ymax = Math.log(-ymax) / Math.log(10);
                    } else {
                        ymin = Math.log(ymin) / Math.log(10);
                        ymax = Math.log(ymax) / Math.log(10);
                    }
                }

                dat_mat = [xmin - xmax, 0, 0, ymin - ymax];
                pix_mat = [x1 - x2, x3 - x4, y1 - y2, y3 - y4];

                a_mat = wpd.mat.mult2x2(dat_mat, wpd.mat.inv2x2(pix_mat));

                if (noRotation) {
                    // avoid rotating the axes if this is selected.
                    if (Math.abs(a_mat[0] * a_mat[3]) > Math.abs(a_mat[1] * a_mat[2])) {
                        // snap to zero deg
                        a_mat[1] = 0;
                        a_mat[2] = 0;
                        a_mat[0] = (xmax - xmin) / (x2 - x1);
                        a_mat[3] = (ymax - ymin) / (y4 - y3);
                    } else {
                        // snap to +/- 90 deg since it appears x-axis is vertical and y is horizontal
                        a_mat[0] = 0;
                        a_mat[3] = 0;
                        a_mat[1] = (xmax - xmin) / (y2 - y1);
                        a_mat[2] = (ymax - ymin) / (x4 - x3);
                    }
                }

                a_inv_mat = wpd.mat.inv2x2(a_mat);
                c_vec[0] = xmin - a_mat[0] * x1 - a_mat[1] * y1;
                c_vec[1] = ymin - a_mat[2] * x3 - a_mat[3] * y3;

                calibration = cal;
                return true;
            };

        this.getBounds = function() {
            return {
                x1: isLogScaleX ? Math.pow(10, xmin) : xmin,
                x2: isLogScaleX ? Math.pow(10, xmax) : xmax,
                y3: isLogScaleY ? Math.pow(10, ymin) : ymin,
                y4: isLogScaleY ? Math.pow(10, ymax) : ymax
            };
        };

        this.isCalibrated = function() {
            return isCalibrated;
        };

        this.calibration = null;

        this.calibrate = function(calib, isLogX, isLogY, noRotationCorrection) {
            this.calibration = calib;
            isCalibrated = processCalibration(calib, isLogX, isLogY, noRotationCorrection);
            return isCalibrated;
        };

        this.pixelToData = function(pxi, pyi) {
            let data = [],
                xp, yp, xf, yf, dat_vec;

            xp = parseFloat(pxi);
            yp = parseFloat(pyi);

            dat_vec = wpd.mat.mult2x2Vec(a_mat, [xp, yp]);
            dat_vec[0] = dat_vec[0] + c_vec[0];
            dat_vec[1] = dat_vec[1] + c_vec[1];

            xf = dat_vec[0];
            yf = dat_vec[1];

            // if x-axis is log scale
            if (isLogScaleX === true) {
                xf = isLogScaleXNegative ? -Math.pow(10, xf) : Math.pow(10, xf);
            }

            // if y-axis is log scale
            if (isLogScaleY === true) {
                yf = isLogScaleYNegative ? -Math.pow(10, yf) : Math.pow(10, yf);
            }

            data[0] = xf;
            data[1] = yf;

            return data;
        };

        this.dataToPixel = function(x, y) {
            let xf, yf, dat_vec, rtnPix;

            if (isLogScaleX) {
                x = isLogScaleXNegative ? Math.log(-x) / Math.log(10) : Math.log(x) / Math.log(10);
            }
            if (isLogScaleY) {
                y = isLogScaleYNegative ? Math.log(-y) / Math.log(10) : Math.log(y) / Math.log(10);
            }

            dat_vec = [x - c_vec[0], y - c_vec[1]];
            rtnPix = wpd.mat.mult2x2Vec(a_inv_mat, dat_vec);

            xf = rtnPix[0];
            yf = rtnPix[1];

            return {
                x: xf,
                y: yf
            };
        };

        this.pixelToLiveString = function(pxi, pyi) {
            let rtnString = '';
            const dataVal = this.pixelToData(pxi, pyi);
            if (isXDate) {
                rtnString += wpd.dateConverter.formatDateNumber(dataVal[0], initialFormattingX);
            } else {
                rtnString += dataVal[0].toExponential(4);
            }
            rtnString += ', ';

            if (isYDate) {
                rtnString += wpd.dateConverter.formatDateNumber(dataVal[1], initialFormattingY);
            } else {
                rtnString += dataVal[1].toExponential(4);
            }
            return rtnString;
        };

        this.isDate = function(varIndex) {
            if (varIndex === 0) {
                return isXDate;
            } else {
                return isYDate;
            }
        };

        this.getInitialDateFormat = function(varIndex) {
            if (varIndex === 0) {
                return initialFormattingX;
            } else {
                return initialFormattingY;
            }
        };

        this.isLogX = function() {
            return isLogScaleX;
        };

        this.isLogXNegative = function() {
            return isLogScaleXNegative;
        }

        this.isLogY = function() {
            return isLogScaleY;
        };

        this.isLogYNegative = function() {
            return isLogScaleYNegative;
        }

        this.noRotation = function() {
            return noRotation;
        };

        this.getOrientation = function() {
            // Used by histogram auto-extract method only at the moment.
            // Just indicate increasing y-axis at the moment so that we can work with histograms.
            return {
                axes: 'Y',
                direction: 'increasing',
                angle: 90
            };
        };

        this.getMetadata = function() {
            // deep clone
            return JSON.parse(JSON.stringify(metadata));
        };

        this.setMetadata = function(obj) {
            // deep clone
            metadata = JSON.parse(JSON.stringify(obj));
        };

        this.name = "XY";
    };

    AxesObj.prototype.numCalibrationPointsRequired = function() {
        return 4;
    };

    AxesObj.prototype.getDimensions = function() {
        return 2;
    };

    AxesObj.prototype.getAxesLabels = function() {
        return ['X', 'Y'];
    };

    return AxesObj;
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.calibrateAxesDialog = (function() {
    let isInitialized = false;
    const dialogId = "calibrate-axes-options";
    const selectedClass = "selectable-item-selected";
    let $selectionItems = [];
    let $selectedItem = null;

    function _init() {
        // grab elements, attach event handlers
        if (isInitialized) {
            return;
        }
        $selectionItems = document.querySelectorAll("#calibrate-axes-options .calibrate-axes-item");
        for (let $item of $selectionItems) {
            $item.addEventListener("click", _onSelect);
        }
        isInitialized = true;
    }

    function _unselectAll() {
        for (let $item of $selectionItems) {
            $item.classList.remove(selectedClass);
            const $infoItem = _getInfoElement($item.id);
            $infoItem.style.display = "none";
        }
        $selectedItem = null;
    }

    function _getChartType(itemId) {
        return itemId.replace("calibrate-axes-option-", "");
    }

    function _getInfoElement(selectionId) {
        const chartType = _getChartType(selectionId);
        const infoId = "calibrate-axes-info-" + chartType;
        return document.getElementById(infoId);
    }

    function _onSelect(ev) {
        _unselectAll();
        let $item = ev.target;
        $item.classList.add(selectedClass);
        const $infoItem = _getInfoElement($item.id);
        $infoItem.style.display = "inline";
        $selectedItem = $item;
    }

    function open() {
        _init();
        // select default item
        if ($selectedItem == null) {
            const $item = $selectionItems[0];
            const $infoItem = _getInfoElement($item.id);
            $item.classList.add(selectedClass);
            $infoItem.style.display = "inline";
            $selectedItem = $item;
        }
        wpd.popup.show(dialogId);
    }

    function cancel() {
        wpd.popup.close(dialogId);
    }

    function calibrate() {
        // do something
        wpd.popup.close(dialogId);
        const chartType = _getChartType($selectedItem.id);
        wpd.alignAxes.start(chartType);
    }

    return {
        open: open,
        cancel: cancel,
        calibrate: calibrate
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.dataTable = (function() {
    const controlPrefix = 'data-number-format';
    var dataProvider, dataCache, sortedData, tableText, selectedDataset, selectedMeasurement;


    function showPlotData() {
        dataProvider = wpd.plotDataProvider;
        selectedDataset = wpd.tree.getActiveDataset();
        selectedMeasurement = null;
        dataProvider.setDataSource(selectedDataset);
        show();
    }

    function showAngleData() {
        dataProvider = wpd.measurementDataProvider;
        selectedMeasurement = wpd.measurementModes.angle.getData();
        selectedDataset = null;
        dataProvider.setDataSource(selectedMeasurement);
        show();
    }

    function showDistanceData() {
        dataProvider = wpd.measurementDataProvider;
        selectedMeasurement = wpd.measurementModes.distance.getData();
        selectedDataset = null;
        dataProvider.setDataSource(selectedMeasurement);
        show();
    }

    function showAreaData() {
        dataProvider = wpd.measurementDataProvider;
        selectedMeasurement = wpd.measurementModes.area.getData();
        selectedDataset = null;
        dataProvider.setDataSource(selectedMeasurement);
        show();
    }

    function show() {
        wpd.graphicsWidget.removeTool();
        wpd.popup.show('csvWindow');
        // restore the formatting settings used last time (also used by Export All)
        wpd.numberFormat.writeControls(controlPrefix, wpd.numberFormat.loadSettings());
        refresh();
    }

    // read the formatting controls, fix a column separator that clashes with
    // the decimal separator, and remember the settings for next time
    function readFormatSettings() {
        const settings = wpd.numberFormat.resolveConflicts(
            wpd.numberFormat.readControls(controlPrefix));
        wpd.numberFormat.writeControls(controlPrefix, settings);
        wpd.numberFormat.saveSettings(settings);
        return settings;
    }

    function refresh() {
        dataCache = dataProvider.getData();
        setupControls();
        sortRawData();
        makeTable();
    }

    function setupControls() {

        let $datasetList = document.getElementById('data-table-dataset-list');
        let $sortingVariables = document.getElementById('data-sort-variables');
        let $variableNames = document.getElementById('dataVariables');
        let $dateFormattingContainer = document.getElementById('data-date-formatting-container');
        let $dateFormatting = document.getElementById('data-date-formatting');
        let datasetHTML = '';
        let sortingHTML = '';
        let dateFormattingHTML = '';
        let isAnyVariableDate = false;
        let showDatasets = selectedDataset != null;
        let showMeasurements = selectedMeasurement != null;

        // gather names
        if (showDatasets) {
            let datasetNames = wpd.appData.getPlotData().getDatasetNames();
            datasetNames.forEach((name) => {
                const escapedName = wpd.utils.escapeHTML(name);
                datasetHTML += "<option value=\"" + escapedName + "\">" + escapedName + "</option>";
            });
            $datasetList.innerHTML = datasetHTML;
            $datasetList.value = selectedDataset.name;
        } else if (showMeasurements) {
            if (wpd.appData.getPlotData().getMeasurementsByType(wpd.AreaMeasurement).length > 0) {
                datasetHTML +=
                    "<option value=\"area\">" + wpd.gettext("area-measurements") + "</option>";
            }
            if (wpd.appData.getPlotData().getMeasurementsByType(wpd.AngleMeasurement).length > 0) {
                datasetHTML +=
                    "<option value=\"angle\">" + wpd.gettext("angle-measurements") + "</option>";
            }
            if (wpd.appData.getPlotData().getMeasurementsByType(wpd.DistanceMeasurement).length >
                0) {
                datasetHTML += "<option value=\"distance\">" +
                    wpd.gettext("distance-measurements") + "</option>";
            }
            $datasetList.innerHTML = datasetHTML;
            if (selectedMeasurement instanceof wpd.AngleMeasurement) {
                $datasetList.value = "angle";
            } else if (selectedMeasurement instanceof wpd.DistanceMeasurement) {
                $datasetList.value = "distance";
            } else if (selectedMeasurement instanceof wpd.AreaMeasurement) {
                $datasetList.value = "area";
            }
        }

        // Variable Names
        $variableNames.innerHTML = dataCache.fields.join(', ');

        $dateFormattingContainer.style.display = 'none';
        sortingHTML += '<option value="raw">' + wpd.gettext('raw') + '</option>';
        for (let i = 0; i < dataCache.fields.length; i++) {

            // Sorting
            if (dataCache.isFieldSortable[i]) {
                sortingHTML += '<option value="' + dataCache.fields[i] + '">' +
                    dataCache.fields[i] + '</option>';
            }

            // Date formatting
            if (dataCache.fieldDateFormat[i] != null) {
                dateFormattingHTML +=
                    '<p>' + dataCache.fields[i] + ' <input type="text" length="15" value="' +
                    dataCache.fieldDateFormat[i] + '" id="data-format-string-' + i + '"/></p>';
                isAnyVariableDate = true;
            }
        }
        if (dataCache.allowConnectivity) {
            sortingHTML +=
                '<option value="NearestNeighbor">' + wpd.gettext('nearest-neighbor') + '</option>';
        }
        $sortingVariables.innerHTML = sortingHTML;
        updateSortingControls();

        if (isAnyVariableDate) {
            $dateFormattingContainer.style.display = 'inline-block';
            $dateFormatting.innerHTML = dateFormattingHTML;
        } else {
            $dateFormattingContainer.style.display = 'hidden';
        }
    }

    function changeDataset() {
        var $datasetList = document.getElementById('data-table-dataset-list');
        if (selectedDataset != null) {
            selectedDataset = wpd.appData.getPlotData().getDatasets()[$datasetList.selectedIndex];
            dataProvider.setDataSource(selectedDataset);
        } else if (selectedMeasurement != null) {
            if ($datasetList.value === "angle") {
                selectedMeasurement =
                    wpd.appData.getPlotData().getMeasurementsByType(wpd.AngleMeasurement)[0];
            } else if ($datasetList.value === "distance") {
                selectedMeasurement =
                    wpd.appData.getPlotData().getMeasurementsByType(wpd.DistanceMeasurement)[0];
            } else if ($datasetList.value === "area") {
                selectedMeasurement =
                    wpd.appData.getPlotData().getMeasurementsByType(wpd.AreaMeasurement)[0];
            }
            dataProvider.setDataSource(selectedMeasurement);
        }
        refresh();
    }

    function updateSortingControls() {
        var sortingKey = document.getElementById('data-sort-variables').value,
            $sortingOrder = document.getElementById('data-sort-order'),
            isConnectivity = sortingKey === 'NearestNeighbor',
            isRaw = sortingKey === 'raw';

        if (isConnectivity || isRaw) {
            $sortingOrder.setAttribute('disabled', true);
        } else {
            $sortingOrder.removeAttribute('disabled');
        }
    }

    function reSort() {
        updateSortingControls();
        sortRawData();
        makeTable();
    }

    function sortRawData() {

        if (dataCache == null || dataCache.rawData == null) {
            return;
        }

        sortedData = dataCache.rawData.slice(0);
        var sortingKey = document.getElementById('data-sort-variables').value,
            sortingOrder = document.getElementById('data-sort-order').value,
            isAscending = sortingOrder === 'ascending',
            isRaw = sortingKey === 'raw',
            isConnectivity = sortingKey === 'NearestNeighbor',
            dataIndex,
            fieldCount = dataCache.fields.length;

        if (isRaw) {
            return;
        }

        if (!isConnectivity) {
            dataIndex = dataCache.fields.indexOf(sortingKey);
            if (dataIndex < 0) {
                return;
            }
            sortedData.sort(function(a, b) {
                if (a[dataIndex] > b[dataIndex]) {
                    return isAscending ? 1 : -1;
                } else if (a[dataIndex] < b[dataIndex]) {
                    return isAscending ? -1 : 1;
                }
                return 0;
            });
            return;
        }

        if (isConnectivity) {
            var mindist, compdist, minindex, rowi, rowcompi,
                rowCount = sortedData.length,
                connFieldIndices = dataCache.connectivityFieldIndices,
                fi, cfi, swp;

            for (rowi = 0; rowi < rowCount - 1; rowi++) {
                minindex = -1;

                // loop through all other points and find the nearest next neighbor
                for (rowcompi = rowi + 1; rowcompi < rowCount; rowcompi++) {
                    compdist = 0;
                    for (fi = 0; fi < connFieldIndices.length; fi++) {
                        cfi = connFieldIndices[fi];
                        compdist += (sortedData[rowi][cfi] - sortedData[rowcompi][cfi]) *
                            (sortedData[rowi][cfi] - sortedData[rowcompi][cfi]);
                    }

                    if ((compdist < mindist) || (minindex === -1)) {
                        mindist = compdist;
                        minindex = rowcompi;
                    }
                }

                // swap (minindex) and (rowi+1) rows
                for (fi = 0; fi < dataCache.fields.length; fi++) {
                    swp = sortedData[minindex][fi];
                    sortedData[minindex][fi] = sortedData[rowi + 1][fi];
                    sortedData[rowi + 1][fi] = swp;
                }
            }
        }
    }

    function makeTable() {
        if (sortedData == null) {
            return;
        }

        const $digitizedDataTable = document.getElementById('digitizedDataTable');
        const settings = readFormatSettings();
        const rows = formatDates(sortedData);

        tableText = '';
        for (let rowi = 0; rowi < rows.length; rowi++) {
            tableText += wpd.numberFormat.formatRow(rows[rowi], settings) + '\n';
        }
        $digitizedDataTable.value = tableText;
    }

    // copy of the rows with date columns formatted per the date format boxes
    function formatDates(data) {
        const dateFormats = [];
        for (let coli = 0; coli < dataCache.fields.length; coli++) {
            if (dataCache.fieldDateFormat[coli] != null) {
                dateFormats[coli] = document.getElementById('data-format-string-' + coli).value;
            }
        }
        return data.map(row => row.map((value, coli) =>
            dateFormats[coli] !== undefined ?
            wpd.dateConverter.formatDateNumber(value, dateFormats[coli]) : value));
    }

    // Same row/column values as makeTable(), but kept as native numbers/strings
    // (no decimal-separator substitution) for use by the MAT/Excel/Python exporters.
    function buildExportTable() {
        if (sortedData == null) {
            return null;
        }

        const settings = readFormatSettings();
        const digits = parseInt(settings.digits, 10);
        const rows = formatDates(sortedData).map(row => row.map(value =>
            wpd.numberFormat.roundNumber(value, settings.style, digits)));

        var datasetName =
            selectedDataset != null ?
            selectedDataset.name :
            ((selectedMeasurement instanceof wpd.AngleMeasurement) ? "angles" : "distances");

        return {
            name: datasetName,
            headers: dataCache.fields,
            rows: rows
        };
    }

    function download() {
        var format = document.getElementById('data-table-download-format').value;

        if (format === 'csv') {
            generateCSV();
            return;
        }

        var table = buildExportTable();
        if (table == null) {
            return;
        }
        wpd.tableExport.download(format, [table], table.name);
    }

    function copyToClipboard() {
        var $digitizedDataTable = document.getElementById('digitizedDataTable');
        $digitizedDataTable.focus();
        $digitizedDataTable.select();
        try {
            document.execCommand('copy');
        } catch (ex) {
            console.log('copyToClipboard', ex.message);
        }
    }

    function generateCSV() {
        var datasetName =
            selectedDataset != null ?
            selectedDataset.name :
            ((selectedMeasurement instanceof wpd.AngleMeasurement) ? "angles" : "distances");
        wpd.download.csv(tableText, datasetName + ".csv");
    }

    function exportToPlotly() {
        if (sortedData == null) {
            return;
        }
        var plotlyData = {
                "data": []
            },
            rowi, coli, fieldName;

        plotlyData.data[0] = {};

        for (rowi = 0; rowi < sortedData.length; rowi++) {
            for (coli = 0; coli < dataCache.fields.length; coli++) {

                fieldName = dataCache.fields[coli];
                // Replace first two to keep plotly happy:
                if (coli === 0) {
                    fieldName = 'x';
                } else if (coli === 1) {
                    fieldName = 'y';
                }

                if (rowi === 0) {
                    plotlyData.data[0][fieldName] = [];
                }

                if (dataCache.fieldDateFormat[coli] != null) {
                    plotlyData.data[0][fieldName][rowi] = wpd.dateConverter.formatDateNumber(
                        sortedData[rowi][coli], 'yyyy-mm-dd hh:ii:ss');
                } else {
                    plotlyData.data[0][fieldName][rowi] = sortedData[rowi][coli];
                }
            }
        }

        wpd.plotly.send(plotlyData);
    }

    return {
        showTable: showPlotData,
        showAngleData: showAngleData,
        showAreaData: showAreaData,
        showDistanceData: showDistanceData,
        updateSortingControls: updateSortingControls,
        reSort: reSort,
        copyToClipboard: copyToClipboard,
        generateCSV: generateCSV,
        exportToPlotly: exportToPlotly,
        download: download,
        changeDataset: changeDataset
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

/* 
    Multi-layered canvas widget to display plot, data, graphics etc. 

    coordinate frames:
        - screen: 
            - x,y pixels on the screen (relative to top-left origin of the canvas)
            - mouse events are in this frame
        - canvas: x,y pixels on the canvas before rotation, but after scaling
        - image: x,y pixels on the image

        flow: image -> scale -> canvas px -> rotate -> screen px
*/
var wpd = wpd || {};

wpd.graphicsWidget = (function() {
    let $mainCanvas = null; // original picture is displayed here
    let $dataCanvas = null; // data points
    let $drawCanvas = null; // selection region graphics etc
    let $hoverCanvas = null; // temp graphics while drawing
    let $topCanvas = null; // top level, handles mouse events
    let $oriImageCanvas = null;
    let $oriDataCanvas = null;
    let $tempImageCanvas = null;

    let $canvasDiv = null;
    let $graphicsContainer = null;

    let mainCtx = null;
    let dataCtx = null;
    let drawCtx = null;
    let hoverCtx = null;
    let topCtx = null;

    let oriImageCtx = null;
    let oriDataCtx = null;
    let tempImageCtx = null;

    let width = 0.0;
    let height = 0.0;
    let originalWidth = 0.0;
    let originalHeight = 0.0;

    // conservative canvas size limits shared by major browsers (e.g. Chrome
    // caps width*height at 268435456, others cap a single side at ~16384/32767)
    const MAX_CANVAS_DIMENSION = 16384;
    const MAX_CANVAS_AREA = 268435456;

    // never let the shorter image dimension shrink below this many px when
    // zooming out - much smaller and the image is too small to see or use
    const MIN_CANVAS_DIMENSION = 200;

    let aspectRatio = 1.0;
    let originalImageData = null;
    let zoomRatio = 1.0;
    let extendedCrosshair = false;
    let hoverTimer = null;
    let activeTool = null;
    let repaintHandler = null;
    let isCanvasInFocus = false;
    let rotation = 0;
    let dpRatio = 1;

    // tracks the raster (backing store) size the main image canvas was last
    // actually rendered at, see resizeMainCanvas()
    let mainRasterWidth = null;
    let mainRasterHeight = null;

    // extra visual scale applied via CSS during an in-progress wheel-zoom
    // preview (see onMouseWheel/resetWheelZoomPreview below); 1 when idle
    let livePreviewScale = 1;

    function posn(ev) { // get screen pixel from event
        let mainCanvasPosition = $mainCanvas.getBoundingClientRect();
        return {
            x: parseInt(ev.pageX - (mainCanvasPosition.left + window.scrollX), 10),
            y: parseInt(ev.pageY - (mainCanvasPosition.top + window.scrollY), 10)
        };
    }

    // screen px -> image px
    function screenToImagePx(screenX, screenY) {
        // during an in-progress wheel-zoom preview, $canvasDiv is visually
        // scaled by livePreviewScale via CSS but the canvases themselves
        // (and zoomRatio) haven't been re-rendered yet - screenX/screenY
        // already reflect that visual scaling (getBoundingClientRect() is
        // transform-aware), so divide it back out to land on the right pixel
        const effectiveZoomRatio = zoomRatio * livePreviewScale;
        const imageX = dpRatio * screenX / effectiveZoomRatio;
        const imageY = dpRatio * screenY / effectiveZoomRatio;

        if (rotation === 0) {
            // this function is often called frequently
            // do not do extra work if canvases have not been rotated
            return {
                x: imageX,
                y: imageY
            };
        } else {
            // rotate given x and y after dividing by zoom ratio
            return getRotatedCoordinates(rotation, 0, imageX, imageY);
        }
    }

    function imageToScreenPx(imageX, imageY) {
        if (rotation === 0) {
            return {
                x: imageX * zoomRatio / dpRatio,
                y: imageY * zoomRatio / dpRatio
            }
        } else {
            const coords = getRotatedCoordinates(0, rotation, imageX, imageY);
            return {
                x: coords.x * zoomRatio / dpRatio,
                y: coords.y * zoomRatio / dpRatio
            }
        }
    }

    // screen px -> canvas px
    function screenToCanvasPx(screenX, screenY) {
        // see screenToImagePx() - screenX/screenY may reflect an in-progress
        // wheel-zoom preview's CSS scaling, which needs to be divided back
        // out since the canvas raster itself hasn't changed yet
        if (rotation === 0) {
            return {
                x: screenX * dpRatio / livePreviewScale,
                y: screenY * dpRatio / livePreviewScale
            };
        } else {
            // divide by zoomRatio to end up into image scale. Then rotate to get into canvas orientation
            let coords = getRotatedCoordinates(rotation, 0, dpRatio * screenX / (zoomRatio * livePreviewScale), dpRatio * screenY / (zoomRatio * livePreviewScale));

            // scale with zoom ratio to get to canvas scale
            return {
                x: coords.x * zoomRatio,
                y: coords.y * zoomRatio,
            };
        }
    }

    // image px -> canvas px
    function imageToCanvasPx(imageX, imageY) {
        return {
            x: imageX * zoomRatio,
            y: imageY * zoomRatio
        };
    }

    function imageToCanvasLength(imageLength) {
        return imageLength * zoomRatio;
    }

    function screenLength(imageLength) {
        return imageLength * zoomRatio / dpRatio;
    }

    function getDisplaySize() {
        return {
            width: width,
            height: height
        };
    }

    function getImageSize() {
        return {
            width: originalWidth,
            height: originalHeight
        };
    }

    function getAllContexts() {
        return {
            mainCtx: mainCtx,
            dataCtx: dataCtx,
            drawCtx: drawCtx,
            hoverCtx: hoverCtx,
            topCtx: topCtx,
            oriImageCtx: oriImageCtx,
            oriDataCtx: oriDataCtx
        };
    }

    function resize(cwidth, cheight) {
        let cssWidth = parseInt(cwidth / dpRatio, 10);
        let cssHeight = parseInt(cheight / dpRatio, 10);

        cwidth = parseInt(cwidth, 10);
        cheight = parseInt(cheight, 10);

        // $canvasDiv.style.width = cwidth + 'px';
        // $canvasDiv.style.height = cheight + 'px';

        $canvasDiv.style.width = cssWidth + 'px';
        $canvasDiv.style.height = cssHeight + 'px';

        // note: $mainCanvas's raster is sized independently, see resizeMainCanvas()
        $dataCanvas.width = cwidth;
        $drawCanvas.width = cwidth;
        $hoverCanvas.width = cwidth;
        $topCanvas.width = cwidth;

        $dataCanvas.height = cheight;
        $drawCanvas.height = cheight;
        $hoverCanvas.height = cheight;
        $topCanvas.height = cheight;

        $mainCanvas.style.width = cssWidth + 'px';
        $dataCanvas.style.width = cssWidth + 'px';
        $drawCanvas.style.width = cssWidth + 'px';
        $hoverCanvas.style.width = cssWidth + 'px';
        $topCanvas.style.width = cssWidth + 'px';

        $mainCanvas.style.height = cssHeight + 'px';
        $dataCanvas.style.height = cssHeight + 'px';
        $drawCanvas.style.height = cssHeight + 'px';
        $hoverCanvas.style.height = cssHeight + 'px';
        $topCanvas.style.height = cssHeight + 'px';

        width = cwidth;
        height = cheight;
    }

    function resetAllLayers() {
        $mainCanvas.width = $mainCanvas.width;
        // canvas content was just wiped - forget the cached raster size so
        // the next resizeMainCanvas() call always redraws, even if the new
        // image happens to land on the same pinned raster dimensions
        mainRasterWidth = null;
        mainRasterHeight = null;
        resetDrawingLayers();
    }

    function resetDrawingLayers() {
        $dataCanvas.width = $dataCanvas.width;
        $drawCanvas.width = $drawCanvas.width;
        $hoverCanvas.width = $hoverCanvas.width;
        $topCanvas.width = $topCanvas.width;
        $oriDataCanvas.width = $oriDataCanvas.width;
    }

    // resizes the main image canvas's raster (backing store) to mwidth x
    // mheight, but only if it isn't already that size - this is the
    // canvas that holds the (potentially large) photographic image, so
    // skipping needless reallocation/clearing here matters for zoom
    // performance. Returns true if the raster was actually (re)sized.
    function resizeMainCanvas(mwidth, mheight) {
        mwidth = parseInt(mwidth, 10);
        mheight = parseInt(mheight, 10);
        if (mwidth === mainRasterWidth && mheight === mainRasterHeight) {
            return false;
        }
        $mainCanvas.width = mwidth;
        $mainCanvas.height = mheight;
        mainRasterWidth = mwidth;
        mainRasterHeight = mheight;
        return true;
    }

    function drawImage(dx, dy) {
        if (originalImageData == null)
            return;

        mainCtx.fillStyle = "rgb(255, 255, 255)";
        mainCtx.fillRect(0, 0, dx, dy);
        mainCtx.drawImage($oriImageCanvas, 0, 0, dx, dy);

        repaintOverlays();
    }

    function repaintOverlays() {
        if (repaintHandler != null && repaintHandler.onRedraw != undefined) {
            repaintHandler.onRedraw();
        }

        if (activeTool != null && activeTool.onRedraw != undefined) {
            activeTool.onRedraw();
        }
    }

    function forceHandlerRepaint() {
        if (repaintHandler != null && repaintHandler.onForcedRedraw != undefined) {
            repaintHandler.onForcedRedraw();
        }
    }

    function setRepainter(fhandle) {
        if (repaintHandler != null && repaintHandler.onRemove != undefined) {
            repaintHandler.onRemove();
        }
        resetDrawingLayers();
        repaintHandler = fhandle;
        if (repaintHandler != null && repaintHandler.onAttach != undefined) {
            repaintHandler.onAttach();
        }
    }

    function getRepainter() {
        return repaintHandler;
    }

    function removeRepainter() {
        if (repaintHandler != null && repaintHandler.onRemove != undefined) {
            repaintHandler.onRemove();
        }
        repaintHandler = null;
    }

    function copyImageDataLayerToScreen() {
        if (rotation % 180 === 0) {
            dataCtx.drawImage($oriDataCanvas, 0, 0, width, height);
        } else {
            dataCtx.drawImage($oriDataCanvas, 0, 0, height, width);
        }
    }

    function getRotationMatrix(degrees, dx, dy) {
        // determine translation (moves origin)
        let xTranslation, yTranslation;
        switch (degrees) {
            case 90:
                xTranslation = dy ?? 0;
                yTranslation = 0;
                break;
            case 180:
                xTranslation = dx ?? 0;
                yTranslation = dy ?? 0;
                break;
            case 270:
                xTranslation = 0;
                yTranslation = dx ?? 0;
                break;
            default:
                xTranslation = 0;
                yTranslation = 0;
                break;
        }

        // convert degrees to radians
        const radians = degrees * Math.PI / 180;

        // define transformation matrix [a, b, c, d, e, f]
        // matrix format:
        //   a c e 0
        //   b d f 0
        //   0 0 1 0
        //   0 0 0 1
        return new DOMMatrix([
            Math.cos(radians),
            Math.sin(radians),
            -Math.sin(radians),
            Math.cos(radians),
            xTranslation,
            yTranslation,
        ]);
    };

    function rotateClockwise() {
        rotateAndResize(90);
    }

    function rotateCounterClockwise() {
        rotateAndResize(-90);
    }

    function rotateAndResize(deltaDegrees = 0, newWidth = null, newHeight = null) {
        // do nothing if delta degrees value is not a multiple of 90
        if (Math.abs(deltaDegrees) % 90 !== 0) {
            return;
        }

        // any real resize/redraw (whether via setZoomRatio, zoomFit, a
        // rotation, or a plain data reset) invalidates an in-progress wheel
        // preview's CSS transform - drop it so it isn't left stacked on top
        // of freshly rendered content
        resetWheelZoomPreview();

        // use provided width and height, if available
        // otherwise, use current zoomed width and height values
        const displayWidth = newWidth ?? (originalWidth * zoomRatio);
        const displayHeight = newHeight ?? (originalHeight * zoomRatio);

        // add delta degrees to rotation
        // if rotation is 0 start at 360
        // modulo to make sure it is 0 <= d < 360
        rotation = ((rotation || 360) + deltaDegrees) % 360;

        // determine if it is necessary to swap canvas width and height
        const dimensions = rotation % 180 === 0 ? [displayWidth, displayHeight] : [displayHeight, displayWidth];

        // setting size clears canvases, update the size of the canvases before transforming
        resize(...dimensions);

        // get transformation matrix and set transform on canvas context
        const matrix = getRotationMatrix(rotation, displayWidth, displayHeight);
        dataCtx.setTransform(matrix);
        drawCtx.setTransform(matrix);
        hoverCtx.setTransform(matrix);
        topCtx.setTransform(matrix);

        // the main image canvas holds a (potentially huge) photographic
        // image, which is by far the most expensive layer to redraw. Once
        // zoomed in past 100%, magnifying further shows no new detail - the
        // source image only has originalWidth x originalHeight pixels of
        // information - so cap its raster at native resolution and let the
        // browser scale the already-rendered bitmap up via CSS (handled by
        // resize() above) instead of re-rendering a huge canvas on every
        // zoom step
        const mainRatio = Math.min(zoomRatio, 1.0);
        const mainWidth = originalWidth * mainRatio;
        const mainHeight = originalHeight * mainRatio;
        const mainDimensions = rotation % 180 === 0 ? [mainWidth, mainHeight] : [mainHeight, mainWidth];

        const mainRasterResized = resizeMainCanvas(...mainDimensions);
        mainCtx.setTransform(getRotationMatrix(rotation, mainWidth, mainHeight));

        if (originalImageData != null) {
            if (mainRasterResized || deltaDegrees !== 0) {
                // raster size changed (zoom crossed the 100% boundary, image
                // rotated, or a new image was loaded) or the rotation changed -
                // previously rendered pixels are no longer valid, so redraw
                drawImage(mainWidth, mainHeight);
            } else {
                // pure zoom change while already above 100%: the existing
                // raster is still valid and just needs to be stretched via CSS
                // (already done by resize()); the other layers were still
                // cleared by resize() above though, so their overlays need a
                // repaint
                repaintOverlays();
            }
        }

        // fire rotation event if image has been rotated
        if (deltaDegrees !== 0) {
            wpd.events.dispatch("wpd.image.rotate", {
                rotation: rotation
            });
        }
    }

    function getRotation() {
        return rotation;
    }

    function setRotation(degrees) {
        rotation = degrees;
    }

    function zoomIn() {
        setZoomRatio(zoomRatio * 1.2);
    }

    function zoomOut() {
        setZoomRatio(zoomRatio / 1.2);
    }

    // wheel-zoom preview: trackpad gestures can fire wheel events far faster
    // than the display refreshes, and a full zoom (resize + redraw + repaint
    // of potentially several large canvases) is too expensive to run on
    // every single one without dropping frames or freezing the tab. So an
    // active gesture is rendered as a cheap CSS transform on $canvasDiv (all
    // 5 stacked canvas layers move/scale together as one image, no canvas
    // work involved), and only actually committed - resized, redrawn, and
    // scrolled into the correct position - once the gesture pauses.
    const WHEEL_ZOOM_COMMIT_DELAY_MS = 150;
    let livePreviewBaseZoomRatio = 1;
    let livePreviewAnchor = null; // {x, y} in posn()'s coordinate space, fixed for the gesture
    let wheelPreviewRafId = null;
    let wheelCommitTimer = null;

    function isWheelZoomPreviewActive() {
        return livePreviewAnchor != null;
    }

    // cancels any in-progress preview and restores $canvasDiv to its
    // untransformed state, without committing a zoom change. Safe to call
    // even when no preview is active - setZoomRatio() always calls this
    // first so a "real" zoom from any source leaves consistent state.
    function resetWheelZoomPreview() {
        livePreviewAnchor = null;
        livePreviewScale = 1;
        if (wheelPreviewRafId != null) {
            cancelAnimationFrame(wheelPreviewRafId);
            wheelPreviewRafId = null;
        }
        if (wheelCommitTimer != null) {
            clearTimeout(wheelCommitTimer);
            wheelCommitTimer = null;
        }
        if ($canvasDiv != null) {
            $canvasDiv.style.transform = '';
            $canvasDiv.style.transformOrigin = '';
        }
    }

    function applyWheelZoomPreviewTransform() {
        wheelPreviewRafId = null;
        if (!isWheelZoomPreviewActive()) {
            return;
        }
        $canvasDiv.style.transform = 'scale(' + livePreviewScale + ')';
    }

    function commitWheelZoomPreview() {
        wheelCommitTimer = null;
        if (!isWheelZoomPreviewActive()) {
            return;
        }
        const finalZoomRatio = livePreviewBaseZoomRatio * livePreviewScale;
        const anchor = livePreviewAnchor;
        setZoomRatio(finalZoomRatio, anchor);
    }

    function onMouseWheel(ev) {
        // require a modifier so plain scrolling still pans the viewport as
        // usual; browsers also report trackpad pinch-to-zoom gestures as
        // wheel events with ctrlKey set, so this covers both cases
        if (!ev.ctrlKey && !ev.metaKey) {
            return;
        }

        if (originalImageData == null) {
            return;
        }

        // prevent the page itself from zooming/scrolling
        ev.preventDefault();

        if (!isWheelZoomPreviewActive()) {
            livePreviewBaseZoomRatio = zoomRatio;
            livePreviewAnchor = posn(ev);
            livePreviewScale = 1;
            $canvasDiv.style.transformOrigin = livePreviewAnchor.x + 'px ' + livePreviewAnchor.y + 'px';
        }

        // scale zoom smoothly and proportionally to how far the wheel/trackpad
        // moved, independent of how large a single deltaY "tick" is on this
        // device, clamped so the eventual commit never exceeds the usual
        // zoom ceiling/floor (avoids a jarring snap once it's committed)
        const zoomFactor = Math.pow(1.05, -ev.deltaY / 100);
        const targetZoomRatio = Math.min(
            Math.max(livePreviewBaseZoomRatio * livePreviewScale * zoomFactor, getMinZoomRatio()),
            getMaxZoomRatio()
        );
        livePreviewScale = targetZoomRatio / livePreviewBaseZoomRatio;

        if (wheelPreviewRafId == null) {
            wheelPreviewRafId = requestAnimationFrame(applyWheelZoomPreviewTransform);
        }

        clearTimeout(wheelCommitTimer);
        wheelCommitTimer = setTimeout(commitWheelZoomPreview, WHEEL_ZOOM_COMMIT_DELAY_MS);
    }

    function zoomFit() {
        let viewportSize = wpd.layoutManager.getGraphicsViewportSize();
        viewportSize.width *= dpRatio;
        viewportSize.height *= dpRatio;
        let newAspectRatio = viewportSize.width / (viewportSize.height * 1.0);

        if (newAspectRatio > aspectRatio) {
            zoomRatio = viewportSize.height / (originalHeight * 1.0);
            rotateAndResize(0, viewportSize.height * aspectRatio, viewportSize.height);
        } else {
            zoomRatio = viewportSize.width / (originalWidth * 1.0);
            rotateAndResize(0, viewportSize.width, viewportSize.width / aspectRatio);
        }
    }

    function zoom100perc() {
        setZoomRatio(1.0);
    }

    function getMaxZoomRatio() {
        const maxRatioByDimension = Math.min(MAX_CANVAS_DIMENSION / originalWidth, MAX_CANVAS_DIMENSION / originalHeight);
        const maxRatioByArea = Math.sqrt(MAX_CANVAS_AREA / (originalWidth * originalHeight));
        return Math.min(maxRatioByDimension, maxRatioByArea);
    }

    function getMinZoomRatio() {
        // for images already smaller than MIN_CANVAS_DIMENSION, cap the
        // floor at true size (1.0) rather than forcing extra magnification -
        // this floor exists to stop runaway zoom-out, not to guarantee a
        // minimum zoom-in, and forcing more than 100% would make true size
        // (the zoom100perc()/Ctrl+0 target) unreachable
        return Math.min(MIN_CANVAS_DIMENSION / Math.min(originalWidth, originalHeight), 1.0);
    }

    // anchorPos, if given, is a {x, y} point in the same coordinate space as
    // posn() (i.e. screen px relative to the canvas's current on-screen
    // top-left, unaffected by scroll) that should stay under the same spot
    // in the viewport after the zoom change - e.g. the mouse cursor during a
    // scroll-wheel zoom. Defaults to the viewport's center.
    function setZoomRatio(zratio, anchorPos) {
        // a "real" zoom commit from any source (buttons, a settled wheel
        // gesture, zoomFit, etc.) always starts from a clean, untransformed
        // state - this must happen before anchorPos is interpreted below,
        // since anchorPos is expressed relative to the untransformed canvas
        resetWheelZoomPreview();

        zratio = Math.min(Math.max(zratio, getMinZoomRatio()), getMaxZoomRatio());

        // remember where the anchor point is, both in image space (so it can
        // be relocated after zooming) and relative to the viewport's visible
        // top-left (so it stays under the same spot on screen, not just
        // "somewhere in the viewport")
        let imageAnchor = null;
        let anchorOffsetX = 0;
        let anchorOffsetY = 0;
        if ($graphicsContainer != null) {
            const pos = anchorPos ?? {
                x: $graphicsContainer.scrollLeft + $graphicsContainer.clientWidth / 2,
                y: $graphicsContainer.scrollTop + $graphicsContainer.clientHeight / 2
            };
            anchorOffsetX = pos.x - $graphicsContainer.scrollLeft;
            anchorOffsetY = pos.y - $graphicsContainer.scrollTop;
            imageAnchor = screenToImagePx(pos.x, pos.y);
        }

        zoomRatio = zratio;
        rotateAndResize(0, originalWidth * zoomRatio, originalHeight * zoomRatio);

        if (imageAnchor != null) {
            const newScreenAnchor = imageToScreenPx(imageAnchor.x, imageAnchor.y);
            $graphicsContainer.scrollLeft = newScreenAnchor.x - anchorOffsetX;
            $graphicsContainer.scrollTop = newScreenAnchor.y - anchorOffsetY;
        }
    }

    function getZoomRatio() {
        return zoomRatio;
    }

    function resetData() {
        $oriDataCanvas.width = $oriDataCanvas.width;
        $dataCanvas.width = $dataCanvas.width;

        // re-rotate canvases
        rotateAndResize();
    }

    function clearData() {
        $oriDataCanvas.width = $oriDataCanvas.width;
        $dataCanvas.width = $dataCanvas.width;
    }

    function resetHover() {
        // canvas could be rotated, so get max screenX and screenY
        let canvasDims = imageToCanvasPx(originalWidth, originalHeight);
        hoverCtx.clearRect(0, 0, canvasDims.x, canvasDims.y);
    }

    function toggleExtendedCrosshair(ev) { // called when backslash is hit
        if (ev.keyCode === 220) {
            ev.preventDefault();
            toggleExtendedCrosshairBtn();
        }
    }

    function toggleExtendedCrosshairBtn() { // called directly when toolbar button is hit
        extendedCrosshair = !(extendedCrosshair);
        let $crosshairBtn = document.getElementById('extended-crosshair-btn');
        if (extendedCrosshair) {
            $crosshairBtn.classList.add('pressed-button');
        } else {
            $crosshairBtn.classList.remove('pressed-button');
        }
        $topCanvas.width = $topCanvas.width;
    }

    function hoverOverCanvas(ev) {
        let pos = posn(ev);
        let xpos = pos.x * dpRatio;
        let ypos = pos.y * dpRatio;
        let imagePos = screenToImagePx(pos.x, pos.y);

        if (extendedCrosshair) {
            $topCanvas.width = $topCanvas.width;
            topCtx.strokeStyle = "rgba(0,0,0, 0.5)";
            topCtx.beginPath();
            topCtx.moveTo(xpos, 0);
            topCtx.lineTo(xpos, height);
            topCtx.moveTo(0, ypos);
            topCtx.lineTo(width, ypos);
            topCtx.stroke();
        }

        setZoomImage(imagePos.x, imagePos.y);
        wpd.zoomView.setCoords(imagePos.x, imagePos.y);
    }

    function getRotatedCoordinates(sourceDegrees, targetDegrees, x, y) {
        // get the delta degrees
        const deltaDegrees = targetDegrees - sourceDegrees;

        // short-circuit
        // return original x and y if delta degrees is not a multiple of 90
        if (Math.abs(deltaDegrees) % 90 !== 0) {
            return {
                x: x,
                y: y
            };
        }

        // determine source rotation image dimensions
        const dimensions = sourceDegrees % 180 === 0 ? {
            x: originalWidth,
            y: originalHeight
        } : {
            x: originalHeight,
            y: originalWidth
        };

        let rotatedX, rotatedY;
        switch (deltaDegrees) {
            case 90:
            case -270:
                rotatedX = dimensions.y - y;
                rotatedY = x;
                break;
            case 180:
            case -180:
                rotatedX = dimensions.x - x;
                rotatedY = dimensions.y - y;
                break;
            case 270:
            case -90:
                rotatedX = y;
                rotatedY = dimensions.x - x;
                break;
            case 360:
            case 0:
            default:
                rotatedX = x;
                rotatedY = y;
                break;
        }

        return {
            x: rotatedX,
            y: rotatedY
        };
    }

    function setZoomImage(ix, iy) {
        const zsize = wpd.zoomView.getSize();
        const zratio = wpd.zoomView.getZoomRatio();
        let zxmin = 0;
        let zymin = 0;
        let zxmax = zsize.width;
        let zymax = zsize.height;

        const iw = zsize.width / zratio;
        const ih = zsize.height / zratio;

        const ix0 = ix - iw / 2.0;
        const iy0 = iy - ih / 2.0;

        let ixmin = ix0;
        let iymin = iy0;
        let ixmax = ix0 + iw;
        let iymax = iy0 + ih;

        if (ix0 < 0) {
            ixmin = 0;
            zxmin = -ix0 * zratio;
        }
        if (iy0 < 0) {
            iymin = 0;
            zymin = -iy0 * zratio;
        }
        if (ix0 + iw >= originalWidth) {
            ixmax = originalWidth;
            zxmax = zxmax - zratio * (originalWidth - (ix0 + iw));
        }
        if (iy0 + ih >= originalHeight) {
            iymax = originalHeight;
            zymax = zymax - zratio * (originalHeight - (iy0 + ih));
        }
        const idata = oriImageCtx.getImageData(parseInt(ixmin, 10), parseInt(iymin, 10),
            parseInt(ixmax - ixmin, 10), parseInt(iymax - iymin, 10));

        const ddata = oriDataCtx.getImageData(parseInt(ixmin, 10), parseInt(iymin, 10),
            parseInt(ixmax - ixmin, 10), parseInt(iymax - iymin, 10));

        for (let index = 0; index < ddata.data.length; index += 4) {
            if (ddata.data[index] != 0 || ddata.data[index + 1] != 0 ||
                ddata.data[index + 2] != 0) {
                const alpha = ddata.data[index + 3] / 255;
                idata.data[index] = (1 - alpha) * idata.data[index] + alpha * ddata.data[index];
                idata.data[index + 1] =
                    (1 - alpha) * idata.data[index + 1] + alpha * ddata.data[index + 1];
                idata.data[index + 2] =
                    (1 - alpha) * idata.data[index + 2] + alpha * ddata.data[index + 2];
            }
        }

        // Make this accurate to subpixel level
        const xcorr = zratio * (parseInt(ixmin, 10) - ixmin);
        const ycorr = zratio * (parseInt(iymin, 10) - iymin);

        wpd.zoomView.setZoomImage(idata, parseInt(zxmin + xcorr, 10), parseInt(zymin + ycorr, 10),
            parseInt(zxmax - zxmin, 10), parseInt(zymax - zymin, 10), getRotationMatrix(rotation, zxmax, zymax));
    }

    function updateZoomOnEvent(ev) {
        const pos = posn(ev);
        const imagePos = screenToImagePx(pos.x, pos.y);
        setZoomImage(imagePos.x, imagePos.y);
        wpd.zoomView.setCoords(imagePos.x, imagePos.y);
    }

    function updateZoomToImagePosn(x, y) {
        setZoomImage(x, y);
        wpd.zoomView.setCoords(x, y);
    }

    function hoverOverCanvasHandler(ev) {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => hoverOverCanvas(ev), 10);
    }

    function dropHandler(ev) {
        wpd.busyNote.show();
        wpd.sidebar.clear();
        const allDrop = ev.dataTransfer.files;
        if (allDrop.length === 1) {
            wpd.imageManager.initializeFileManager(allDrop);
            wpd.appData.reset();
            wpd.imageManager.loadFromFile(allDrop[0]);
        } else {
            wpd.messagePopup.show(title = "Drag & Drop", msg = "Only one image can be dragged and dropped into the UI at a time");
            wpd.busyNote.close();
        }
    }

    function pasteHandler(ev) {
        if (ev.clipboardData !== undefined) {
            const items = ev.clipboardData.items;
            if (items !== undefined) {
                for (let i = 0; i < items.length; i++) {
                    if (items[i].kind === "file" && items[i].type.indexOf("image") !== -1) {
                        wpd.popup.close('loadNewImage');
                        wpd.busyNote.show();
                        wpd.sidebar.clear();
                        const imageFile = items[i].getAsFile();
                        wpd.imageManager.initializeFileManager([imageFile]);
                        wpd.appData.reset();
                        wpd.imageManager.loadFromFile(imageFile);
                    }
                }
            }
        }
    }

    function init() {
        dpRatio = window.devicePixelRatio;
        $mainCanvas = document.getElementById('mainCanvas');
        $dataCanvas = document.getElementById('dataCanvas');
        $drawCanvas = document.getElementById('drawCanvas');
        $hoverCanvas = document.getElementById('hoverCanvas');
        $topCanvas = document.getElementById('topCanvas');

        $oriImageCanvas = document.createElement('canvas');
        $oriDataCanvas = document.createElement('canvas');
        $tempImageCanvas = document.createElement('canvas');

        mainCtx = $mainCanvas.getContext('2d');
        dataCtx = $dataCanvas.getContext('2d');
        hoverCtx = $hoverCanvas.getContext('2d');
        topCtx = $topCanvas.getContext('2d');
        drawCtx = $drawCanvas.getContext('2d');

        oriImageCtx = $oriImageCanvas.getContext('2d');
        oriDataCtx = $oriDataCanvas.getContext('2d');
        tempImageCtx = $tempImageCanvas.getContext('2d');

        $canvasDiv = document.getElementById('canvasDiv');
        $graphicsContainer = document.getElementById('graphicsContainer');

        // Ctrl/Cmd + scroll (or trackpad pinch) to zoom, centered on the cursor
        if ($graphicsContainer != null) {
            $graphicsContainer.addEventListener('wheel', onMouseWheel, {
                passive: false
            });
        }

        // Extended crosshair
        document.addEventListener('keydown', function(ev) {
            if (isCanvasInFocus) {
                toggleExtendedCrosshair(ev);
            }
        }, false);

        // hovering over canvas
        $topCanvas.addEventListener('mousemove', hoverOverCanvasHandler, false);

        // drag over canvas
        $topCanvas.addEventListener('dragover', function(evt) {
            evt.preventDefault();
        }, true);
        $topCanvas.addEventListener("drop", function(evt) {
            evt.preventDefault();
            dropHandler(evt);
        }, true);

        $topCanvas.addEventListener("mousemove", onMouseMove, false);
        $topCanvas.addEventListener("click", onMouseClick, false);
        $topCanvas.addEventListener("mouseup", onMouseUp, false);
        $topCanvas.addEventListener("mousedown", onMouseDown, false);
        $topCanvas.addEventListener("mouseout", onMouseOut, true);
        document.addEventListener("mouseup", onDocumentMouseUp, false);

        document.addEventListener("mousedown", function(ev) {
            if (ev.target === $topCanvas) {
                isCanvasInFocus = true;
            } else {
                isCanvasInFocus = false;
            }
        }, false);
        document.addEventListener("keydown", function(ev) {
            if (isCanvasInFocus) {
                onKeyDown(ev);
            }
        }, true);

        wpd.zoomView.initZoom();

        // Paste image from clipboard
        window.addEventListener('paste', function(event) {
            pasteHandler(event);
        }, false);
    }

    function loadImage(originalImage, savedRotation) {
        // re-init if the canvas elements aren't the ones currently in the
        // document (e.g. the page's canvas markup was rebuilt) - a no-op in
        // normal app usage, where the canvases are static and never detached
        if ($mainCanvas == null || !$mainCanvas.isConnected) {
            init();
        }
        removeTool();
        removeRepainter();
        originalWidth = originalImage.width;
        originalHeight = originalImage.height;
        aspectRatio = originalWidth / (originalHeight * 1.0);
        $oriImageCanvas.width = originalWidth;
        $oriImageCanvas.height = originalHeight;
        $oriDataCanvas.width = originalWidth;
        $oriDataCanvas.height = originalHeight;
        oriImageCtx.drawImage(originalImage, 0, 0, originalWidth, originalHeight);
        originalImageData = oriImageCtx.getImageData(0, 0, originalWidth, originalHeight);
        setRotation(savedRotation);
        resetAllLayers();
        zoomFit();
        return originalImageData;
    }

    function loadImageFromData(idata, iwidth, iheight, keepZoom) {
        removeTool();
        removeRepainter();
        originalWidth = iwidth;
        originalHeight = iheight;
        aspectRatio = originalWidth / (originalHeight * 1.0);
        $oriImageCanvas.width = originalWidth;
        $oriImageCanvas.height = originalHeight;
        $oriDataCanvas.width = originalWidth;
        $oriDataCanvas.height = originalHeight;
        oriImageCtx.putImageData(idata, 0, 0);
        originalImageData = idata;
        resetAllLayers();

        if (!keepZoom) {
            zoomFit();
        } else {
            setZoomRatio(zoomRatio);
        }
    }

    function saveImage() {
        const exportCanvas = document.createElement('canvas');
        const exportCtx = exportCanvas.getContext('2d');
        exportCanvas.width = originalWidth;
        exportCanvas.height = originalHeight;
        exportCtx.drawImage($oriImageCanvas, 0, 0, originalWidth, originalHeight);
        const exportData = exportCtx.getImageData(0, 0, originalWidth, originalHeight);
        const dLayer = oriDataCtx.getImageData(0, 0, originalWidth, originalHeight);
        for (let di = 0; di < exportData.data.length; di += 4) {
            if (dLayer.data[di] != 0 || dLayer.data[di + 1] != 0 || dLayer.data[di + 2] != 0) {
                const alpha = dLayer.data[di + 3] / 255;
                exportData.data[di] = (1 - alpha) * exportData.data[di] + alpha * dLayer.data[di];
                exportData.data[di + 1] =
                    (1 - alpha) * exportData.data[di + 1] + alpha * dLayer.data[di + 1];
                exportData.data[di + 2] =
                    (1 - alpha) * exportData.data[di + 2] + alpha * dLayer.data[di + 2];
            }
        }
        exportCtx.putImageData(exportData, 0, 0);
        // browsers (and the desktop app) block opening data: URLs in a new tab, so download a PNG
        exportCanvas.toBlob(function(blob) {
            wpd.download.file(blob, 'wpd_image.png', 'image/png');
        }, 'image/png');
    }

    // run an external operation on the image data. this would normally mean a reset.
    function runImageOp(operFn) {
        let opResult = operFn(originalImageData, originalWidth, originalHeight);
        loadImageFromData(opResult.imageData, opResult.width, opResult.height, opResult.keepZoom);
    }

    function getImageData() {
        return originalImageData;
    }

    function getBase64Image() {
        return $oriImageCanvas.toDataURL();
    }

    function setTool(tool) {
        if (activeTool != null && activeTool.onRemove != undefined) {
            activeTool.onRemove();
        }
        activeTool = tool;
        if (activeTool != null && activeTool.onAttach != undefined) {
            activeTool.onAttach();
        }
    }

    function removeTool() {
        if (activeTool != null && activeTool.onRemove != undefined) {
            activeTool.onRemove();
        }
        activeTool = null;
    }

    function onMouseMove(ev) {
        if (activeTool != null && activeTool.onMouseMove != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseMove(ev, pos, imagePos);
        }
    }

    function onMouseClick(ev) {
        if (activeTool != null && activeTool.onMouseClick != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseClick(ev, pos, imagePos);
        }
    }

    function onDocumentMouseUp(ev) {
        if (activeTool != null && activeTool.onDocumentMouseUp != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onDocumentMouseUp(ev, pos, imagePos);
        }
    }

    function onMouseUp(ev) {
        if (activeTool != null && activeTool.onMouseUp != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseUp(ev, pos, imagePos);
        }
    }

    function onMouseDown(ev) {
        if (activeTool != null && activeTool.onMouseDown != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseDown(ev, pos, imagePos);
        }
    }

    function onMouseOut(ev) {
        if (activeTool != null && activeTool.onMouseOut != undefined) {
            const pos = posn(ev);
            const imagePos = screenToImagePx(pos.x, pos.y);
            activeTool.onMouseOut(ev, pos, imagePos);
        }
    }

    function onKeyDown(ev) {
        if (activeTool != null && activeTool.onKeyDown != undefined) {
            activeTool.onKeyDown(ev);
        }
    }

    // for use when downloading wpd project file
    // converts all images (except pdfs) to png
    function getImageFiles() {
        let imageFiles = [];
        for (const file of wpd.appData.getFileManager().getFiles()) {
            let imageFile;
            if (file.type === 'application/pdf') {
                imageFile = file;
            } else {
                imageFile = _convertToPNG(file);
            }
            imageFiles.push(imageFile);
        }
        return Promise.all(imageFiles);
    }

    function _convertToPNG(imageFile) {
        return new Promise((resolve, reject) => {
            // reject any non-image files
            if (imageFile.type.match("image.*")) {
                let reader = new FileReader();
                reader.onload = function() {
                    let url = reader.result;
                    new Promise((resolve, reject) => {
                        let image = new Image();
                        image.onload = function() {
                            $tempImageCanvas.width = image.width;
                            $tempImageCanvas.height = image.height;
                            tempImageCtx.drawImage(image, 0, 0, image.width, image.height);
                            resolve();
                        };
                        image.src = url;
                    }).then(() => {
                        let imageURL = $tempImageCanvas.toDataURL('image/png');
                        let bstr = atob(imageURL.split(',')[1]);
                        let n = bstr.length;
                        let u8arr = new Uint8Array(n);
                        while (n--) {
                            u8arr[n] = bstr.charCodeAt(n);
                        }
                        resolve(new File([u8arr], imageFile.name, {
                            type: 'image/png',
                            encoding: 'utf-8',
                        }));
                        tempImageCtx.clearRect(0, 0, $tempImageCanvas.width, $tempImageCanvas.height);
                    });
                };
                reader.readAsDataURL(imageFile);
            } else {
                reject();
            }
        });
    }

    return {
        zoomIn: zoomIn,
        zoomOut: zoomOut,
        zoomFit: zoomFit,
        zoom100perc: zoom100perc,
        toggleExtendedCrosshairBtn: toggleExtendedCrosshairBtn,
        setZoomRatio: setZoomRatio,
        getZoomRatio: getZoomRatio,
        getMaxZoomRatio: getMaxZoomRatio,
        getMinZoomRatio: getMinZoomRatio,

        rotateClockwise: rotateClockwise,
        rotateCounterClockwise: rotateCounterClockwise,
        rotateAndResize: rotateAndResize,
        getRotation: getRotation,
        setRotation: setRotation,
        getRotationMatrix: getRotationMatrix,
        getRotatedCoordinates: getRotatedCoordinates,

        runImageOp: runImageOp,

        setTool: setTool,
        removeTool: removeTool,

        getAllContexts: getAllContexts,
        resetData: resetData,
        clearData: clearData,
        resetHover: resetHover,
        screenToImagePx: screenToImagePx,
        imageToCanvasPx: imageToCanvasPx,
        imageToScreenPx: imageToScreenPx,
        screenToCanvasPx: screenToCanvasPx,
        screenLength: screenLength,
        imageToCanvasLength: imageToCanvasLength,

        updateZoomOnEvent: updateZoomOnEvent,
        updateZoomToImagePosn: updateZoomToImagePosn,

        getDisplaySize: getDisplaySize,
        getImageSize: getImageSize,

        copyImageDataLayerToScreen: copyImageDataLayerToScreen,
        setRepainter: setRepainter,
        removeRepainter: removeRepainter,
        forceHandlerRepaint: forceHandlerRepaint,
        getRepainter: getRepainter,

        saveImage: saveImage,
        loadImage: loadImage,

        getBase64Image: getBase64Image,
        getImageFiles: getImageFiles
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// layoutManager.js - manage layout of main sections on the screen.
var wpd = wpd || {};
wpd.layoutManager = (function() {
    var layoutTimer, $graphicsContainer, $sidebarContainer, $sidebarControlsContainer,
        $mainContainer, $treeContainer;

    // Redo layout when window is resized
    function adjustLayout() {
        let windowWidth = parseInt(document.body.offsetWidth, 10);
        let windowHeight = parseInt(document.body.offsetHeight, 10);

        $sidebarContainer.style.height = windowHeight + 'px';
        $sidebarControlsContainer.style.height = windowHeight - 280 + 'px';
        $mainContainer.style.width = windowWidth - $sidebarContainer.offsetWidth + 'px';
        $mainContainer.style.height = windowHeight + 'px';
        const $projectBanner = document.getElementById('currentProjectBanner');
        const bannerHeight = $projectBanner ? $projectBanner.offsetHeight : 0;
        $graphicsContainer.style.height = windowHeight - 85 - bannerHeight + 'px';
        $treeContainer.style.height = windowHeight - 85 - bannerHeight + 'px';
        wpd.sidebar.resize();
    }

    function getGraphicsViewportSize() {
        return {
            width: $graphicsContainer.offsetWidth,
            height: $graphicsContainer.offsetHeight
        };
    }

    // event handler
    function adjustLayoutOnResize(ev) {
        clearTimeout(layoutTimer);
        layoutTimer = setTimeout(adjustLayout, 80);
    }

    // Set initial layout. Called right when the app is loaded.
    function initialLayout() {
        // do initial layout and also bind to the window resize event
        $graphicsContainer = document.getElementById('graphicsContainer');
        $sidebarContainer = document.getElementById('sidebarContainer');
        $sidebarControlsContainer = document.getElementById('sidebarControlsContainer');
        $mainContainer = document.getElementById('mainContainer');
        $treeContainer = document.getElementById('left-side-container');
        adjustLayout();

        window.addEventListener('resize', adjustLayoutOnResize, false);

        wpd.tree.init();
        wpd.tooltip.init();
        wpd.toolbar.show('quick-actions-toolbar');
    }

    return {
        initialLayout: initialLayout,
        getGraphicsViewportSize: getGraphicsViewportSize
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.pointGroups = (function() {
    const settingsPopupID = "point-group-settings-popup";
    const deleteTuplePopupID = "point-tuple-delete-popup";

    const tableSelector = "#point-group-table";
    const controlsSelector = "#point-groups-controls";
    const displayGroupSelector = "#current-point-group-name";
    const displayTupleSelector = "#current-point-tuple-index";
    const defaultGroupSelector = "#point-group-0";
    const editPointGroupsButtonSelector = "#dataset-edit-point-groups-button";

    let deletedGroupIndexes = [];
    let currentTupleIndex = null;
    let currentGroupIndex = 0;

    let datasetSelectHandler = null;
    window.onload = () => {
        // attach listener on dataset select
        datasetSelectHandler = wpd.events.addListener("wpd.dataset.select", payload => {
            // hide edit point groups button if dataset is associated with a map axes
            const $editPointGroupsButton = document.querySelector(editPointGroupsButtonSelector);
            let axes = wpd.appData.getPlotData().getAxesForDataset(payload.dataset);
            if (axes != null) {
                $editPointGroupsButton.hidden = (axes instanceof wpd.MapAxes);
            }
        });
    };

    function showSettingsPopup() {
        // populate UI with existing point groups
        const dataset = wpd.tree.getActiveDataset();
        const pointGroups = dataset.getPointGroups();
        pointGroups.forEach((name, index) => {
            if (index > 0) {
                // add a row for each except default group
                wpd.pointGroups.addSettingsRow(false, name);
            } else {
                // set input value on default group
                document.querySelector(defaultGroupSelector).value = name;
            }
        });

        wpd.popup.show(settingsPopupID);
    }

    function closeSettingsPopup() {
        wpd.popup.close(settingsPopupID);

        // reset UI
        const $rows = document.querySelector(tableSelector).children;
        // spread the htmlCollection to an array to iterate
        [...$rows].forEach($row => {
            // note: the htmlCollection is live, therefore rowIndex will
            // update on each remove() call
            if ($row.rowIndex > 0) {
                // remove the rest
                $row.remove();
            } else {
                // clear input on default group
                document.querySelector(defaultGroupSelector).value = "";
            }
        });

        // clear deleted indexes
        deletedGroupIndexes = [];
    }

    function showDeleteTuplePopup(yesCallback, noCallback) {
        wpd.okCancelPopup.show(
            wpd.gettext("tuple-delete-title"), wpd.gettext("tuple-delete-text"),
            yesCallback, noCallback,
            wpd.gettext("yes"), wpd.gettext("no")
        );
    }

    function showDeleteGroupPopup(yesCallback, noCallback) {
        wpd.okCancelPopup.show(
            wpd.gettext("group-delete-title"), wpd.gettext("group-delete-text"),
            yesCallback, noCallback,
            wpd.gettext("yes"), wpd.gettext("no")
        );
    }

    function _getRowHTML(index, name) {
        const value = wpd.utils.escapeHTML(name || "");
        const groupText = wpd.gettext("point-group-group");
        const deleteGroupText = wpd.gettext("point-group-delete-group");

        // html templates
        const labelHTML = `${groupText} <span>${index}</span>: `;
        const inputHTML = `<input id="point-group-${index}" type="text" value="${value}" />`;
        const actionsHTML = `<input type="button" value="${deleteGroupText}" onclick="wpd.pointGroups.deleteSettingsRow(this)" />`;

        return `<tr><td>${labelHTML}</td><td>${inputHTML}</td><td>${actionsHTML}</td></tr>`;
    }

    function addSettingsRow(focus, name) {
        const $table = document.querySelector(tableSelector);
        const nextIndex = $table.lastElementChild.rowIndex + 1;

        // create new input "row"
        const $template = document.createElement("template");
        $template.innerHTML = _getRowHTML(nextIndex, name);

        // append new row
        $table.appendChild($template.content.firstChild);

        // focus on new input
        if (focus) {
            document.querySelector(`#point-group-${nextIndex}`).focus();
        }
    }

    function deleteSettingsRow($el) {
        const $targetRow = $el.closest("tr");

        deletedGroupIndexes.push($targetRow.rowIndex);

        // delete the target row
        $targetRow.remove();

        // re-index all rows
        const $rows = document.querySelector(tableSelector).children;
        // spread the htmlCollection to an array to iterate
        [...$rows].forEach($row => {
            const $cells = $row.children;
            const index = $row.rowIndex;

            $cells[0].querySelector("span").innerText = index;
            $cells[1].querySelector("input").setAttribute("id", `point-group-${index}`);
        });
    }

    function saveSettings() {
        if (deletedGroupIndexes.length > 0) {
            wpd.pointGroups.showDeleteGroupPopup(
                _saveSettings.bind(null, true),
                _saveSettings.bind(null, false)
            );
        } else {
            _saveSettings();
        }
    }

    function _saveSettings(deletePoints) {
        // get existing point groups
        const dataset = wpd.tree.getActiveDataset();
        const pointGroups = dataset.getPointGroups();

        // get new point groups
        const $rows = document.querySelector(tableSelector).children;
        // spread the htmlCollection to an array to iterate
        let newPointGroups = [...$rows].map($row => {
            return $row.querySelector(`#point-group-${$row.rowIndex}`).value;
        });

        // only primary group collected, check for custom name
        if (newPointGroups.length === 1) {
            // no custom name, empty out array
            if (!newPointGroups[0]) {
                newPointGroups = [];
            }

            // hide point group controls
            wpd.pointGroups.hideControls();
        } else if (newPointGroups.length > 1) {
            // display point group controls
            wpd.pointGroups.showControls();
        }

        // handle deleted groups in tuples
        if (deletedGroupIndexes.length > 0) {
            const axes = wpd.tree.getActiveAxes();

            // sort delete group indexes in descending order
            deletedGroupIndexes.sort((a, b) => b - a).forEach(groupIndex => {
                if (deletePoints) {
                    // find all pixel indexes in the group
                    const pixelIndexes = dataset.getPixelIndexesInGroup(groupIndex).sort((a, b) => b - a);

                    // remove all pixels
                    pixelIndexes.forEach(pixelIndex => {
                        if (pixelIndex !== null) {
                            dataset.removePixelAtIndex(pixelIndex);
                            dataset.refreshTuplesAfterPixelRemoval(pixelIndex);
                        }
                    });

                    // refresh UI
                    wpd.graphicsWidget.resetData();
                    wpd.graphicsWidget.forceHandlerRepaint();
                    wpd.dataPointCounter.setCount(dataset.getCount());

                    // dispatch point delete event
                    pixelIndexes.forEach(pixelIndex => {
                        wpd.events.dispatch("wpd.dataset.point.delete", {
                            axes: axes,
                            dataset: dataset,
                            index: pixelIndex
                        });
                    });
                }

                // remove the group from the tuples
                dataset.removePointGroupFromTuples(groupIndex);
            });
        }

        // handle added groups in tuples
        const addedCount = newPointGroups.length + deletedGroupIndexes.length - pointGroups.length;
        if (addedCount > 0) {
            dataset.refreshTuplesAfterGroupAdd(addedCount);
        }

        // set new point group
        dataset.setPointGroups(newPointGroups);

        // clear indexes if settings have just been added
        if (pointGroups.length === 0) {
            currentTupleIndex = null;
            currentGroupIndex = 0;
        }

        // refresh control display
        wpd.pointGroups.refreshControls();

        // close popup
        wpd.pointGroups.closeSettingsPopup();
    }

    function showControls() {
        document.querySelector(controlsSelector).hidden = false;
    }

    function hideControls() {
        document.querySelector(controlsSelector).hidden = true;
    }

    function refreshControls() {
        let name = wpd.tree.getActiveDataset().getPointGroups()[currentGroupIndex];

        if (!name) {
            name = currentGroupIndex === 0 ?
                wpd.gettext("point-group-primary-group") :
                `${wpd.gettext("point-group-group")} ${currentGroupIndex}`;
        }

        let tuple = currentTupleIndex;
        if (currentTupleIndex === null) {
            tuple = `(${wpd.gettext("point-group-new-tuple")})`
        }

        document.querySelector(displayGroupSelector).innerText = name;
        document.querySelector(displayTupleSelector).innerText = tuple;
    }

    function previousGroup() {
        const dataset = wpd.tree.getActiveDataset();

        // do nothing if already at the first group of the first tuple
        if (currentTupleIndex !== 0 || currentGroupIndex !== 0) {
            let previousTupleIndex = -1;
            let previousGroupIndex = -1;

            const tuples = dataset.getAllTuples();
            const startTupleIndex = currentTupleIndex === null ? tuples.length - 1 : currentTupleIndex;
            for (let tupleIndex = startTupleIndex; tupleIndex >= 0; tupleIndex--) {
                const tuple = tuples[tupleIndex];

                // if tuple is ever undefined, assume it has been deleted
                // set pointer to new entry
                if (tuple === undefined) {
                    previousTupleIndex = null;
                    previousGroupIndex = 0;
                    break;
                }

                // start group index search at the end
                let startGroupIndex = tuple.length - 1;
                if (tupleIndex === currentTupleIndex) {
                    // at where tuple search began, exclude current group index
                    startGroupIndex = currentGroupIndex - 1;
                }

                // if start group index is negative, skip to the previous tuple
                if (startGroupIndex > -1) {
                    const groupIndex = tuple.lastIndexOf(null, startGroupIndex);

                    if (groupIndex > -1) {
                        // tuple and group with empty slot identified
                        // set as current tuple and group
                        previousTupleIndex = tupleIndex;
                        previousGroupIndex = groupIndex;
                        break;
                    }
                }
            }

            // stay put if no open slot found
            if (previousTupleIndex !== -1 && previousGroupIndex !== -1) {
                currentTupleIndex = previousTupleIndex;
                currentGroupIndex = previousGroupIndex;
            }
        }

        wpd.pointGroups.refreshControls();
    }

    function nextGroup() {
        const dataset = wpd.tree.getActiveDataset();

        // do nothing if already at a new entry
        if (currentTupleIndex !== null) {
            let nextTupleIndex = -1;
            let nextGroupIndex = -1;

            const tuples = dataset.getAllTuples();
            for (let tupleIndex = currentTupleIndex; tupleIndex < tuples.length; tupleIndex++) {
                const tuple = tuples[tupleIndex];

                // exclude current tuple and group from search
                let startGroupIndex = 0;
                if (tupleIndex === currentTupleIndex) {
                    startGroupIndex = currentGroupIndex + 1;
                }

                const groupIndex = tuple.indexOf(null, startGroupIndex);

                if (groupIndex > -1) {
                    // tuple and group with empty slot identified
                    // set as current tuple and group
                    nextTupleIndex = tupleIndex;
                    nextGroupIndex = groupIndex;
                    break;
                }
            }

            if (nextTupleIndex === -1 && nextGroupIndex === -1) {
                // no open slots, go to new tuple at first group
                currentTupleIndex = null;
                currentGroupIndex = 0;
            } else {
                // open slot found
                currentTupleIndex = nextTupleIndex;
                currentGroupIndex = nextGroupIndex;
            }
        }

        wpd.pointGroups.refreshControls();
    }

    function getCurrentGroupIndex() {
        return currentGroupIndex;
    }

    function setCurrentGroupIndex(groupIndex) {
        currentGroupIndex = groupIndex;
    }

    function getCurrentTupleIndex() {
        return currentTupleIndex;
    }

    function setCurrentTupleIndex(tupleIndex) {
        currentTupleIndex = tupleIndex;
    }

    return {
        showSettingsPopup: showSettingsPopup,
        closeSettingsPopup: closeSettingsPopup,
        addSettingsRow: addSettingsRow,
        deleteSettingsRow: deleteSettingsRow,
        saveSettings: saveSettings,
        previousGroup: previousGroup,
        nextGroup: nextGroup,
        getCurrentGroupIndex: getCurrentGroupIndex,
        setCurrentGroupIndex: setCurrentGroupIndex,
        getCurrentTupleIndex: getCurrentTupleIndex,
        setCurrentTupleIndex: setCurrentTupleIndex,
        showControls: showControls,
        hideControls: hideControls,
        refreshControls: refreshControls,
        showDeleteTuplePopup: showDeleteTuplePopup,
        showDeleteGroupPopup: showDeleteGroupPopup
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Handle popup windows
var wpd = wpd || {};
wpd.popup = (function() {
    let dragInfo = null;
    let $activeWindow = null;

    function show(popupid) {

        // Dim lights to make it obvious that these are modal dialog boxes.
        let shadowDiv = document.getElementById('shadow');
        shadowDiv.style.visibility = "visible";

        // Display the popup
        let pWindow = document.getElementById(popupid);
        let screenWidth = parseInt(window.innerWidth, 10);
        let screenHeight = parseInt(window.innerHeight, 10);
        let pWidth = parseInt(pWindow.offsetWidth, 10);
        let pHeight = parseInt(pWindow.offsetHeight, 10);
        let xPos = (screenWidth - pWidth) / 2;
        let yPos = (screenHeight - pHeight) / 2;
        yPos = yPos > 60 ? 60 : yPos;
        pWindow.style.left = xPos + 'px';
        pWindow.style.top = yPos + 'px';
        pWindow.style.visibility = "visible";

        // Attach drag events to the header
        for (let i = 0; i < pWindow.childNodes.length; i++) {
            if (pWindow.childNodes[i].className === 'popupheading') {
                pWindow.childNodes[i].addEventListener("mousedown", startDragging, false);
                break;
            }
        }

        window.addEventListener("keydown", handleKeydown, false);

        $activeWindow = pWindow;

        // set focus to first input field
        let inputs = pWindow.getElementsByTagName("input");
        if (inputs.length > 0) {
            inputs[0].focus();
        }
    }

    function close(popupid) {

        let shadowDiv = document.getElementById('shadow');
        shadowDiv.style.visibility = "hidden";

        let pWindow = document.getElementById(popupid);
        pWindow.style.visibility = "hidden";

        removeDragMask();

        window.removeEventListener("keydown", handleKeydown, false);
        $activeWindow = null;
    }

    function startDragging(ev) {
        // Create a drag mask that will react to mouse action after this point
        let $dragMask = document.createElement('div');
        $dragMask.className = 'popup-drag-mask';
        $dragMask.style.display = 'inline-block';
        $dragMask.addEventListener('mousemove', dragMouseMove, false);
        $dragMask.addEventListener('mouseup', dragMouseUp, false);
        $dragMask.addEventListener('mouseout', dragMouseOut, false);
        document.body.appendChild($dragMask);

        dragInfo = {
            dragMaskDiv: $dragMask,
            initialMouseX: ev.pageX,
            initialMouseY: ev.pageY,
            initialWindowX: $activeWindow.offsetLeft,
            initialWindowY: $activeWindow.offsetTop
        };

        ev.preventDefault();
        ev.stopPropagation();
    }

    function dragMouseMove(ev) {
        moveWindow(ev);
        ev.stopPropagation();
        ev.preventDefault();
    }

    function dragMouseUp(ev) {
        moveWindow(ev);
        removeDragMask();
        ev.stopPropagation();
        ev.preventDefault();
    }

    function moveWindow(ev) {
        let newWindowX = (dragInfo.initialWindowX + ev.pageX - dragInfo.initialMouseX);
        let newWindowY = (dragInfo.initialWindowY + ev.pageY - dragInfo.initialMouseY);
        let appWidth = parseInt(document.body.offsetWidth, 10);
        let appHeight = parseInt(document.body.offsetHeight, 10);
        let windowWidth = parseInt($activeWindow.offsetWidth, 10);
        let windowHeight = parseInt($activeWindow.offsetHeight, 10);

        // move only up to a reasonable bound:
        if (newWindowX + 0.7 * windowWidth < appWidth && newWindowX > 0 && newWindowY > 0 &&
            newWindowY + 0.5 * windowHeight < appHeight) {
            $activeWindow.style.top = newWindowY + 'px';
            $activeWindow.style.left = newWindowX + 'px';
        }
    }

    function dragMouseOut(ev) {
        removeDragMask();
    }

    function removeDragMask() {
        if (dragInfo != null && dragInfo.dragMaskDiv != null) {
            dragInfo.dragMaskDiv.removeEventListener('mouseout', dragMouseOut, false);
            dragInfo.dragMaskDiv.removeEventListener('mouseup', dragMouseUp, false);
            dragInfo.dragMaskDiv.removeEventListener('mousemove', dragMouseMove, false);
            dragInfo.dragMaskDiv.style.display = 'none';
            document.body.removeChild(dragInfo.dragMaskDiv);
            dragInfo = null;
        }
    }

    function handleKeydown(e) {
        if (wpd.keyCodes.isEsc(e.keyCode)) {
            close($activeWindow.id);
        }
    }

    return {
        show: show,
        close: close
    };
})();

wpd.busyNote = (function() {
    let $elem = null;
    let isVisible = false;

    function getElem() {
        $elem = document.getElementById('wait');
    }

    function show() {
        if (isVisible) {
            return;
        }
        if ($elem == null) {
            getElem();
        }
        $elem.style.visibility = "visible";
        isVisible = true;
    }

    function close() {
        if (!isVisible) {
            return;
        }
        if ($elem == null) {
            getElem();
        }
        $elem.style.visibility = "hidden";
        isVisible = false;
    }

    return {
        show: show,
        close: close
    };
})();

wpd.messagePopup = (function() {
    var close_callback;

    function show(title, msg, callback) {
        wpd.popup.show('messagePopup');
        document.getElementById('message-popup-heading').innerHTML = title;
        document.getElementById('message-popup-text').innerHTML = msg;
        close_callback = callback;
    }

    function close() {
        wpd.popup.close('messagePopup');
        if (close_callback != null) {
            close_callback();
        }
    }

    return {
        show: show,
        close: close
    };
})();

wpd.okCancelPopup = (function() {
    var okCallback, cancelCallback;

    function show(title, msg, ok_callback, cancel_callback, ok_text, cancel_text) {
        wpd.popup.show("okCancelPopup");
        document.getElementById("ok-cancel-popup-heading").innerHTML = title;
        document.getElementById("ok-cancel-popup-text").innerHTML = msg;
        document.getElementById("ok-cancel-popup-ok-button").value = ok_text || wpd.gettext("ok");
        document.getElementById("ok-cancel-popup-cancel-button").value = cancel_text || wpd.gettext("cancel");
        okCallback = ok_callback;
        cancelCallback = cancel_callback;
    }

    function ok() {
        wpd.popup.close("okCancelPopup");
        if (okCallback != null) {
            okCallback();
        }
    }

    function cancel() {
        wpd.popup.close("okCancelPopup");
        if (cancelCallback != null) {
            cancelCallback();
        }
    }

    return {
        show: show,
        ok: ok,
        cancel: cancel
    };
})();

wpd.unsupported = function() {
    wpd.messagePopup.show(wpd.gettext('unsupported'), wpd.gettext('unsupported-text'));
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};
wpd.sidebar = (function() {
    function show(sbid) { // Shows a specific sidebar
        clear();
        let sb = document.getElementById(sbid);
        sb.style.display = "inline-block";
        sb.style.height = parseInt(document.body.offsetHeight, 10) - 280 + 'px';
    }

    function clear() { // Clears all open sidebars

        const sidebarList = document.getElementsByClassName('sidebar');
        for (let ii = 0; ii < sidebarList.length; ii++) {
            sidebarList[ii].style.display = "none";
        }
    }

    function resize() {

        let sidebarList = document.getElementsByClassName('sidebar');
        for (let ii = 0; ii < sidebarList.length; ii++) {
            if (sidebarList[ii].style.display === "inline-block") {
                sidebarList[ii].style.height =
                    parseInt(document.body.offsetHeight, 10) - 280 + 'px';
            }
        }
    }

    return {
        show: show,
        clear: clear,
        resize: resize
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};
wpd.toolbar = (function() {
    function show(tbid) { // Shows a specific toolbar
        clear();
        let tb = document.getElementById(tbid);
        tb.style.display = "inline-block";
    }

    function clear() { // Clears all open toolbars
        const toolbarList = document.getElementsByClassName('toolbar');
        for (let ii = 0; ii < toolbarList.length; ii++) {
            if (toolbarList[ii].classList.contains("permanent-toolbar")) {
                // skip permanent toolbars
                continue;
            }
            toolbarList[ii].style.display = "none";
        }
    }

    return {
        show: show,
        clear: clear
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.tooltip = (function() {

    let $tooltip = null;

    function showTooltip(event) {
        const $e = event.target;
        const tip = $e.dataset.tooltip;
        if (tip != null && tip != "" && $tooltip != null) {
            const rect = $e.getBoundingClientRect();
            let x = rect.x + 5;
            let y = rect.bottom + 5;
            $tooltip.style.display = 'inline-block';
            $tooltip.innerHTML = tip;
            if ($tooltip.clientWidth + x > window.innerWidth) {
                x = rect.right - $tooltip.clientWidth + 5;
            }
            $tooltip.style.top = y + 'px';
            $tooltip.style.left = x + 'px';
        }
    }

    function hideTooltip() {
        $tooltip.style.display = 'none';
    }

    function init() {
        $tooltip = document.getElementById('wpd-tooltip');
        const $elems = document.querySelectorAll(".has-tooltip");
        for (let $e of $elems) {
            $e.addEventListener("mouseenter", showTooltip);
            $e.addEventListener("mouseleave", hideTooltip);
        }
    }

    return {
        init: init
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.TreeWidget = class {
    constructor($elem) {
        this.$mainElem = $elem;
        this.treeData = null;
        this.itemColors = {};
        this.$mainElem.addEventListener("click", e => this._onclick(e));
        this.$mainElem.addEventListener("keydown", e => this._onkeydown(e));
        this.$mainElem.addEventListener("dblclick", e => this._ondblclick(e));
        this.idmap = [];
        this.itemCount = 0;
        this.selectedPath = null;
    }

    _renderFolder(data, basePath, isInnerFolder) {
        if (data == null)
            return;

        let htmlStr = "";

        if (isInnerFolder) {
            htmlStr = "<ul class=\"tree-list\">";
        } else {
            htmlStr = "<ul class=\"tree-list-root\">";
        }

        for (let i = 0; i < data.length; i++) {
            let item = data[i];
            this.itemCount++;
            if (typeof(item) === "string") {
                let itemPath = basePath + "/" + item;
                htmlStr += "<li title=\"" + wpd.utils.escapeHTML(item) + "\">";
                htmlStr += "<span class=\"tree-item\" id=\"tree-item-id-" + this.itemCount + "\">";
                let itemColor = this.itemColors[itemPath];
                if (typeof(itemColor) !== 'undefined') {
                    htmlStr += "<div class=\"tree-item-icon\" style=\"background-color: " + itemColor.toRGBString() + ";\"></div>";
                }
                htmlStr += wpd.utils.escapeHTML(item) + "</span>";
                this.idmap[this.itemCount] = itemPath;
            } else if (typeof(item) === "object") {
                htmlStr += "<li>";
                let labelKey = Object.keys(item)[0];
                htmlStr += "<span class=\"tree-folder\" id=\"tree-item-id-" + this.itemCount +
                    "\">" + wpd.utils.escapeHTML(labelKey) + "</span>";
                this.idmap[this.itemCount] = basePath + "/" + labelKey;
                htmlStr += this._renderFolder(item[labelKey], basePath + "/" + labelKey, true);
            }
            htmlStr += "</li>";
        }
        htmlStr += "</ul>";
        return (htmlStr);
    }

    // Expected format:
    // treeData = ["item0", {"folder0": ["sub-item0", "sub-item1"]}, "item1"]
    // itemColors = {"path0" : wpd.Color, "path1" : wpd.Color}
    render(treeData, itemColors) {
        this.idmap = [];
        this.itemCount = 0;
        this.treeData = treeData;
        this.itemColors = itemColors;
        this.$mainElem.innerHTML = this._renderFolder(this.treeData, "", false);
        this.selectedPath = null;
    }

    _unselectAll() {
        const $folders = this.$mainElem.querySelectorAll(".tree-folder");
        const $items = this.$mainElem.querySelectorAll(".tree-item");
        $folders.forEach(function($e) {
            $e.classList.remove("tree-selected");
        });
        $items.forEach(function($e) {
            $e.classList.remove("tree-selected");
        });
        this.selectedPath = null;
    }

    selectPath(itemPath, suppressSecondaryActions) {
        const itemId = this.idmap.indexOf(itemPath);
        if (itemId >= 0) {
            this._unselectAll();
            this.selectedPath = itemPath;
            const $item = document.getElementById("tree-item-id-" + itemId);
            $item.classList.add("tree-selected");
            if (this.itemSelectionCallback != null) {
                this.itemSelectionCallback($item, itemPath, suppressSecondaryActions);
            }
        }
    }

    _onclick(e) {
        const isItem = e.target.classList.contains("tree-item");
        const isFolder = e.target.classList.contains("tree-folder");
        if (isItem || isFolder) {
            this._unselectAll();
            e.target.classList.add("tree-selected");
            if (this.itemSelectionCallback != null) {
                let itemId = parseInt(e.target.id.replace("tree-item-id-", ""), 10);
                if (!isNaN(itemId)) {
                    this.selectedPath = this.idmap[itemId];
                    this.itemSelectionCallback(e.target, this.idmap[itemId], false);
                }
            }
        }
    }

    _onkeydown(e) {
        // allow either F2 or Meta+R to trigger rename
        if (e.key === "F2" || (e.key.toLowerCase() === "r" && e.metaKey)) {
            if (this.itemRenameCallback) {
                this.itemRenameCallback(e.target, this.selectedPath, false);
                e.preventDefault();
            }
        }
    }

    _ondblclick(e) {
        if (this.itemRenameCallback) {
            this.itemRenameCallback(e.target, this.selectedPath, false);
            e.preventDefault();
            e.stopPropagation();
        }
    }

    onItemSelection(callback) {
        this.itemSelectionCallback = callback;
    }

    onItemRename(callback) {
        this.itemRenameCallback = callback;
    }

    getSelectedPath() {
        return this.selectedPath;
    }
};

wpd.tree = (function() {
    let treeWidget = null;
    let activeDataset = null;
    let activeAxes = null;

    // polyfill for IE11/Microsoft Edge
    if (window.NodeList && !NodeList.prototype.forEach) {
        NodeList.prototype.forEach = function(callback, thisArg) {
            thisArg = thisArg || window;
            for (let i = 0; i < this.length; i++) {
                callback.call(thisArg, this[i], i, this);
            }
        };
    }

    function buildTree() {
        if (treeWidget == null) {
            return;
        }
        let treeData = [];
        let itemColors = {};

        const plotData = wpd.appData.getPlotData();
        const fileManager = wpd.appData.getFileManager();
        const pageManager = wpd.appData.getPageManager();
        const currentFileIndex = fileManager.currentFileIndex();

        // Image item
        treeData.push(wpd.gettext('image'));

        // Axes folder
        let axesNames = plotData.getAxesNames();
        const axesFileMap = fileManager.getAxesNameMap();
        axesNames = axesNames.filter(name => axesFileMap[name] === currentFileIndex);
        let axesFolder = {};
        if (wpd.appData.isMultipage()) {
            const currentPage = pageManager.currentPage();
            const axesPageMap = pageManager.getAxesNameMap();
            axesFolder[wpd.gettext("axes")] = axesNames.filter(
                name => axesPageMap[name] === currentPage
            );
        } else {
            axesFolder[wpd.gettext("axes")] = axesNames;
        }
        treeData.push(axesFolder);

        // Datasets folder
        let datasetNames = plotData.getDatasetNames();
        const datasetFileMap = fileManager.getDatasetNameMap();
        datasetNames = datasetNames.filter(name => datasetFileMap[name] === currentFileIndex);
        let datasetsFolder = {};
        if (wpd.appData.isMultipage()) {
            const currentPage = pageManager.currentPage();
            const datasetPageMap = pageManager.getDatasetNameMap();
            datasetsFolder[wpd.gettext("datasets")] = datasetNames.filter(
                name => datasetPageMap[name] === currentPage
            );
        } else {
            datasetsFolder[wpd.gettext("datasets")] = datasetNames;
        }
        treeData.push(datasetsFolder);

        // Dataset colors
        for (let ds of plotData.getDatasets()) {
            if (ds.colorRGB != null) {
                itemColors["/" + wpd.gettext("datasets") + "/" + ds.name] = ds.colorRGB;
            }
        }

        // Measurements folder
        let distMeasures = fileManager.filterToCurrentFileMeasurements(
            plotData.getMeasurementsByType(wpd.DistanceMeasurement)
        );
        let angleMeasures = fileManager.filterToCurrentFileMeasurements(
            plotData.getMeasurementsByType(wpd.AngleMeasurement)
        );
        let areaMeasures = fileManager.filterToCurrentFileMeasurements(
            plotData.getMeasurementsByType(wpd.AreaMeasurement)
        );
        if (wpd.appData.isMultipage()) {
            distMeasures = pageManager.filterToCurrentPageMeasurements(distMeasures);
            angleMeasures = pageManager.filterToCurrentPageMeasurements(angleMeasures);
            areaMeasures = pageManager.filterToCurrentPageMeasurements(areaMeasures);
        }

        let measurementItems = [];
        if (areaMeasures.length > 0) {
            measurementItems.push(wpd.gettext("area"));
        }
        if (angleMeasures.length > 0) {
            measurementItems.push(wpd.gettext("angle"));
        }
        if (distMeasures.length > 0) {
            measurementItems.push(wpd.gettext("distance"));
        }
        let measurementFolder = {};
        measurementFolder[wpd.gettext("measurements")] = measurementItems;
        treeData.push(measurementFolder);

        treeWidget.render(treeData, itemColors);

        showTreeItemWidget(null);
    }

    function showTreeItemWidget(id) {
        const $treeWidgets = document.querySelectorAll(".tree-widget");
        $treeWidgets.forEach(function($e) {
            if ($e.id === id) {
                $e.style.display = "inline";
            } else {
                $e.style.display = "none";
            }
        });
    }

    function resetGraphics() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        wpd.sidebar.clear();
    }

    function onDatasetSelection(elem, path, suppressSecondaryActions) {
        // get dataset index
        const plotData = wpd.appData.getPlotData();
        const dsNamesColl = plotData.getDatasetNames();
        const dsIdx = dsNamesColl.indexOf(path.replace("/" + wpd.gettext("datasets") + "/", ""));
        if (dsIdx >= 0) {
            if (!suppressSecondaryActions) {
                // clean up existing UI
                resetGraphics();
            }

            activeDataset = plotData.getDatasets()[dsIdx];

            if (!suppressSecondaryActions) {
                // set up UI for the new dataset
                wpd.acquireData.load();
            }
        }
        showTreeItemWidget('dataset-item-tree-widget');
        renderDatasetAxesSelection();
        setDatasetDisplayColor();
        // dispatch dataset select event
        wpd.events.dispatch("wpd.dataset.select", {
            dataset: activeDataset
        });
    }

    function onDatasetGroupSelection() {
        resetGraphics();

        let axesList = [];
        let datasetList = [];

        const plotData = wpd.appData.getPlotData();
        const fileManager = wpd.appData.getFileManager();
        const datasetFileMap = fileManager.getDatasetNameMap();
        const currentFileIndex = fileManager.currentFileIndex();

        let datasets = plotData.getDatasets().filter(d => datasetFileMap[d.name] === currentFileIndex);

        if (wpd.appData.isMultipage()) {
            const pageManager = wpd.appData.getPageManager();
            const currentPage = pageManager.currentPage();
            const datasetPageMap = pageManager.getDatasetNameMap();
            for (let ds of datasets.filter(d => datasetPageMap[d.name] === currentPage)) {
                axesList.push(plotData.getAxesForDataset(ds));
                datasetList.push(ds);
            }
        } else {
            for (let ds of datasets) {
                axesList.push(plotData.getAxesForDataset(ds));
                datasetList.push(ds);
            }
        }
        wpd.graphicsWidget.setRepainter(new wpd.MultipleDatasetRepainter(axesList, datasetList));
    }

    function renderDatasetAxesSelection() {
        if (activeDataset == null)
            return;
        const plotData = wpd.appData.getPlotData();
        const axesNames = plotData.getAxesNames();
        const dsaxes = plotData.getAxesForDataset(activeDataset);
        const $selection = document.getElementById("dataset-item-axes-select");

        const fileManager = wpd.appData.getFileManager();
        const axesFileMap = fileManager.getAxesNameMap();
        const currentFileIndex = fileManager.currentFileIndex();
        let innerHTML = "<option value='-1'>None</option>";
        if (wpd.appData.isMultipage()) {
            const pageManager = wpd.appData.getPageManager();
            const currentPage = pageManager.currentPage();
            const axesPageMap = pageManager.getAxesNameMap();
            for (let axIdx = 0; axIdx < axesNames.length; axIdx++) {
                if (
                    axesFileMap[axesNames[axIdx]] === currentFileIndex &&
                    axesPageMap[axesNames[axIdx]] === currentPage
                ) {
                    innerHTML += "<option value='" + axIdx + "'>" + wpd.utils.escapeHTML(axesNames[axIdx]) + "</option>";
                }
            }
        } else {
            for (let axIdx = 0; axIdx < axesNames.length; axIdx++) {
                if (axesFileMap[axesNames[axIdx]] === currentFileIndex) {
                    innerHTML += "<option value='" + axIdx + "'>" + wpd.utils.escapeHTML(axesNames[axIdx]) + "</option>";
                }
            }
        }
        $selection.innerHTML = innerHTML;

        if (dsaxes == null) {
            $selection.value = "-1";
        } else {
            $selection.value = axesNames.indexOf(dsaxes.name);
        }
        activeAxes = dsaxes;
    }

    function setDatasetDisplayColor() {
        if (activeDataset == null) {
            return;
        }
        let $btn = document.getElementById("dataset-display-color-picker-button");
        $btn.style.backgroundColor = activeDataset.colorRGB.toRGBString();
    }

    function renderAreaAxesSelection() {
        renderAxesSelectionForMeasurement(wpd.measurementModes.area);
    }

    function renderDistanceAxesSelection() {
        renderAxesSelectionForMeasurement(wpd.measurementModes.distance);
    }

    function renderAxesSelectionForMeasurement(mode) {
        const plotData = wpd.appData.getPlotData();
        const axesColl = plotData.getAxesColl();
        const isDist = mode == wpd.measurementModes.distance;

        const fileManager = wpd.appData.getFileManager();
        const axesFileMap = fileManager.getAxesNameMap();
        const currentFileIndex = fileManager.currentFileIndex();

        let msColl = fileManager.filterToCurrentFileMeasurements(
            isDist ? plotData.getMeasurementsByType(wpd.DistanceMeasurement) :
            plotData.getMeasurementsByType(wpd.AreaMeasurement)
        );
        let ms;

        let innerHTML = "<option value='-1'>None</option>";
        if (wpd.appData.isMultipage()) {
            const pageManager = wpd.appData.getPageManager();
            const currentPage = pageManager.currentPage();
            const axesPageMap = pageManager.getAxesNameMap();

            msColl = pageManager.filterToCurrentPageMeasurements(msColl);
            ms = msColl[msColl.length - 1];

            for (let axIdx = 0; axIdx < axesColl.length; axIdx++) {
                if (
                    axesFileMap[axesColl[axIdx].name] === currentFileIndex &&
                    axesPageMap[axesColl[axIdx].name] === currentPage &&
                    (
                        axesColl[axIdx] instanceof wpd.ImageAxes ||
                        axesColl[axIdx] instanceof wpd.MapAxes
                    )
                ) {
                    innerHTML += "<option value='" + axIdx + "'>" + wpd.utils.escapeHTML(axesColl[axIdx].name) + "</option>";
                }
            }
        } else {
            ms = msColl[0];

            for (let axIdx = 0; axIdx < axesColl.length; axIdx++) {
                if (
                    axesFileMap[axesColl[axIdx].name] === currentFileIndex &&
                    (
                        axesColl[axIdx] instanceof wpd.ImageAxes ||
                        axesColl[axIdx] instanceof wpd.MapAxes
                    )
                ) {
                    innerHTML += "<option value='" + axIdx + "'>" + wpd.utils.escapeHTML(axesColl[axIdx].name) + "</option>";
                }
            }
        }

        const $selection = isDist ? document.getElementById("distance-item-axes-select") :
            document.getElementById("area-item-axes-select");
        $selection.innerHTML = innerHTML;

        const axes = plotData.getAxesForMeasurement(ms);
        if (axes == null) {
            $selection.value = "-1";
        } else {
            $selection.value = axesColl.indexOf(axes);
        }
        activeAxes = axes;
    }

    function onAxesSelection(elem, path, suppressSecondaryActions) {
        resetGraphics();
        showTreeItemWidget("axes-item-tree-widget");
        const axName = path.replace("/" + wpd.gettext("axes") + "/", "");
        const plotData = wpd.appData.getPlotData();
        const axIdx = plotData.getAxesNames().indexOf(axName);
        activeAxes = plotData.getAxesColl()[axIdx];
        const allowEdit = !(activeAxes instanceof wpd.ImageAxes);
        if (allowEdit) {
            wpd.alignAxes.reloadCalibrationForEditing();
        }
        // dispatch axes select event
        wpd.events.dispatch("wpd.axes.select", {
            axes: activeAxes
        });
    }

    function onImageSelection(elem, path, suppressSecondaryActions) {
        resetGraphics();
        activeAxes = null;
        showTreeItemWidget('image-item-tree-widget');
        wpd.sidebar.show('image-editing-sidebar');
        wpd.appData.getUndoManager().updateUI();
    }

    function onSelection(elem, path, suppressSecondaryActions) {
        if (path === '/' + wpd.gettext('image')) {
            onImageSelection(elem, path, suppressSecondaryActions);
        } else if (path.startsWith('/' + wpd.gettext('image') + '/')) {
            selectPath('/' + wpd.gettext('image'));
        } else if (path === '/' + wpd.gettext('datasets')) {
            onDatasetGroupSelection();
            showTreeItemWidget('dataset-group-tree-widget');
            activeAxes = null;
        } else if (path === '/' + wpd.gettext('axes')) {
            resetGraphics();
            showTreeItemWidget('axes-group-tree-widget');
            activeAxes = null;
        } else if (path === '/' + wpd.gettext('measurements')) {
            resetGraphics();
            showTreeItemWidget('measurement-group-tree-widget');
            activeAxes = null;
        } else if (path === '/' + wpd.gettext('measurements') + '/' + wpd.gettext('distance')) {
            if (!suppressSecondaryActions) {
                wpd.measurement.start(wpd.measurementModes.distance);
            }
            showTreeItemWidget('distance-item-tree-widget');
            renderDistanceAxesSelection();
        } else if (path === '/' + wpd.gettext('measurements') + '/' + wpd.gettext('angle')) {
            if (!suppressSecondaryActions) {
                wpd.measurement.start(wpd.measurementModes.angle);
            }
            showTreeItemWidget('angle-item-tree-widget');
            activeAxes = null;
        } else if (path === '/' + wpd.gettext('measurements') + '/' + wpd.gettext('area')) {
            if (!suppressSecondaryActions) {
                wpd.measurement.start(wpd.measurementModes.area);
            }
            showTreeItemWidget('area-item-tree-widget');
            renderAreaAxesSelection();
        } else if (path.startsWith('/' + wpd.gettext('datasets') + '/')) {
            onDatasetSelection(elem, path, suppressSecondaryActions);
        } else if (path.startsWith('/' + wpd.gettext('axes') + '/')) {
            onAxesSelection(elem, path, suppressSecondaryActions);
        } else {
            resetGraphics();
            showTreeItemWidget(null);
            activeAxes = null;
        }
    }

    function onRename(elem, path, suppressSecondaryActions) {
        if (path.startsWith("/" + wpd.gettext("datasets") + "/")) {
            wpd.dataSeriesManagement.showRenameDataset();
        } else if (path.startsWith("/" + wpd.gettext("axes") + "/")) {
            wpd.alignAxes.showRenameAxes();
        }
    }

    function init() {
        const $treeElem = document.getElementById("tree-container");
        treeWidget = new wpd.TreeWidget($treeElem);
        treeWidget.onItemSelection(onSelection)
        treeWidget.onItemRename(onRename);
        buildTree();
    }

    function refresh() {
        buildTree();
    }

    function refreshPreservingSelection(forceRefresh) {
        if (treeWidget != null) {
            const selectedPath = treeWidget.getSelectedPath();
            refresh();
            treeWidget.selectPath(selectedPath, !forceRefresh);
        } else {
            refresh();
        }
    }

    function selectPath(path, suppressSecondaryActions) {
        treeWidget.selectPath(path, suppressSecondaryActions);
    }

    function addMeasurement(mode) {
        wpd.measurement.start(mode);
        refresh();
        let suppressSecondaryActions = true;
        if (wpd.appData.isMultipage()) suppressSecondaryActions = false;
        if (mode === wpd.measurementModes.distance) {
            wpd.tree.selectPath("/" + wpd.gettext("measurements") + "/" + wpd.gettext("distance"),
                suppressSecondaryActions);
        } else if (mode === wpd.measurementModes.angle) {
            wpd.tree.selectPath("/" + wpd.gettext("measurements") + "/" + wpd.gettext("angle"),
                suppressSecondaryActions);
        } else if (mode === wpd.measurementModes.area) {
            wpd.tree.selectPath("/" + wpd.gettext("measurements") + "/" + wpd.gettext("area"),
                suppressSecondaryActions);
        }
    }

    function getActiveDataset() {
        return activeDataset;
    }

    function getActiveAxes() {
        return activeAxes;
    }

    return {
        init: init,
        refresh: refresh,
        refreshPreservingSelection: refreshPreservingSelection,
        selectPath: selectPath,
        addMeasurement: addMeasurement,
        getActiveDataset: getActiveDataset,
        getActiveAxes: getActiveAxes
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.webcamCapture = (function() {
    var cameraStream;

    function isSupported() {
        return !(getUserMedia() == null);
    }

    function unsupportedBrowser() {
        wpd.messagePopup.show(wpd.gettext('webcam-capture'), wpd.gettext('webcam-capture-text'));
    }

    function getUserMedia() {
        return navigator.getUserMedia || navigator.webkitGetUserMedia ||
            navigator.mozGetUserMedia || navigator.msGetUserMedia;
    }

    function start() {
        if (!isSupported()) {
            unsupportedBrowser();
            return;
        }
        wpd.popup.show('webcamCapture');
        var $camVideo = document.getElementById('webcamVideo');
        navigator.getUserMedia = getUserMedia();
        navigator.getUserMedia({
                video: true
            },
            function(stream) {
                cameraStream = stream;
                $camVideo.src = window.URL.createObjectURL(stream);
            },
            function() {});
    }

    function capture() {
        var $webcamCanvas = document.createElement('canvas'),
            $camVideo = document.getElementById('webcamVideo'),
            webcamCtx = $webcamCanvas.getContext('2d'),
            imageData;
        $webcamCanvas.width = $camVideo.videoWidth;
        $webcamCanvas.height = $camVideo.videoHeight;
        webcamCtx.drawImage($camVideo, 0, 0);
        imageData = webcamCtx.getImageData(0, 0, $webcamCanvas.width, $webcamCanvas.height);
        cameraOff();
        wpd.graphicsWidget.runImageOp(function() {
            return {
                imageData: imageData,
                width: $webcamCanvas.width,
                height: $webcamCanvas.height
            };
        });
    }

    function cameraOff() {
        if (cameraStream != undefined) {
            cameraStream.stop();
        }
        wpd.popup.close('webcamCapture');
    }

    function cancel() {
        cameraOff();
    }

    return {
        start: start,
        cancel: cancel,
        capture: capture
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};
wpd.zoomView = (function() {
    let zCanvas = null;
    let zCrossHair = null;
    let zctx = null;
    let zchCtx = null;
    let tempCanvas = null;
    let tctx = null;
    let zWindowWidth = 250;
    let zWindowHeight = 250;
    let $mPosn = null;
    let pix = [];
    let zoomRatio = 5;
    let crosshairColorText = 'black';
    let showTicks = true;
    let dpRatio = 1.0;

    pix[0] = [];

    function init() {
        dpRatio = window.devicePixelRatio;
        zCanvas = document.getElementById('zoomCanvas');
        zCrossHair = document.getElementById('zoomCrossHair');
        if (dpRatio != 1) {
            zCanvas.width = zWindowWidth * dpRatio;
            zCanvas.height = zWindowHeight * dpRatio;
            zCanvas.style.width = zWindowWidth + 'px';
            zCanvas.style.height = zWindowHeight + 'px';

            zCrossHair.width = zWindowWidth * dpRatio;
            zCrossHair.height = zWindowHeight * dpRatio;
            zCrossHair.style.width = zWindowWidth + 'px';
            zCrossHair.style.height = zWindowHeight + 'px';

            zWindowWidth = zWindowWidth * dpRatio;
            zWindowHeight = zWindowHeight * dpRatio;
        }
        tempCanvas = document.createElement('canvas');
        $mPosn = document.getElementById('mousePosition');
        zctx = zCanvas.getContext('2d');
        zchCtx = zCrossHair.getContext("2d");
        tctx = tempCanvas.getContext('2d');
        zoomRatio = 5;
        drawCrosshair();
    }

    function drawCrosshair() {
        if (zCrossHair == null) {
            return;
        }
        zCrossHair.width = zCrossHair.width;
        if (crosshairColorText === 'black') {
            zchCtx.strokeStyle = "rgba(0,0,0,1)";
        } else if (crosshairColorText === 'red') {
            zchCtx.strokeStyle = "rgba(255,0,0,1)";
        } else if (crosshairColorText === 'yellow') {
            zchCtx.strokeStyle = "rgba(255,255,0,1)";
        } else {
            zchCtx.strokeStyle = "rgba(0,0,0,1)";
        }

        zchCtx.beginPath();
        zchCtx.lineWidth = dpRatio;
        zchCtx.moveTo(zWindowWidth / 2, 0);
        zchCtx.lineTo(zWindowWidth / 2, zWindowHeight);
        zchCtx.moveTo(0, zWindowHeight / 2);
        zchCtx.lineTo(zWindowWidth, zWindowHeight / 2);
        if (showTicks) {
            drawTicks();
        }
        zchCtx.stroke();
    }

    // Tick marks along the crosshair, one per image pixel (or every 2, 5,
    // 10... pixels when magnification is low), with a longer tick every 5,
    // to help find the center of a marker (#296).
    function drawTicks() {
        const pixelSpacing = parseFloat(zoomRatio) * dpRatio; // canvas px per image px
        if (!(pixelSpacing > 0)) {
            return;
        }
        const minSpacing = 6 * dpRatio;
        let step = 1;
        for (const s of [1, 2, 5, 10, 20, 50, 100]) {
            step = s;
            if (s * pixelSpacing >= minSpacing) {
                break;
            }
        }
        const spacing = step * pixelSpacing;
        const cx = zWindowWidth / 2;
        const cy = zWindowHeight / 2;
        const count = Math.floor(Math.max(cx, cy) / spacing);
        for (let i = 1; i <= count; i++) {
            const len = (i % 5 === 0 ? 6 : 3) * dpRatio;
            for (const sign of [-1, 1]) {
                const d = sign * i * spacing;
                // ticks on the horizontal line
                zchCtx.moveTo(cx + d, cy - len);
                zchCtx.lineTo(cx + d, cy + len);
                // ticks on the vertical line
                zchCtx.moveTo(cx - len, cy + d);
                zchCtx.lineTo(cx + len, cy + d);
            }
        }
    }

    function setZoomRatio(zratio) {
        zoomRatio = zratio;
        drawCrosshair();
    }

    function getZoomRatio() {
        return zoomRatio;
    }

    function getSize() {
        return {
            width: zWindowWidth,
            height: zWindowHeight
        };
    }

    function setZoomImage(imgData, x0, y0, zwidth, zheight, matrix) {
        tempCanvas.width = zwidth / zoomRatio;
        tempCanvas.height = zheight / zoomRatio;
        tctx.putImageData(imgData, 0, 0);
        zCanvas.width = zCanvas.width;
        // rotate zoom canvas after reset (setting width resets)
        zctx.setTransform(matrix);
        zctx.drawImage(tempCanvas, x0, y0, zwidth, zheight);
    }

    function setCoords(imageX, imageY) {
        const axes = wpd.tree.getActiveAxes();
        if (axes != null) {
            $mPosn.innerHTML = axes.pixelToLiveString(imageX, imageY);
        } else {
            $mPosn.innerHTML = imageX.toFixed(2) + ', ' + imageY.toFixed(2);
        }
    }

    function showSettingsWindow() {
        document.getElementById('zoom-magnification-value').value = zoomRatio;
        document.getElementById('zoom-crosshair-color-value').value = crosshairColorText;
        document.getElementById('zoom-crosshair-ticks-value').checked = showTicks;
        wpd.popup.show('zoom-settings-popup');
    }

    function applySettings() {
        zoomRatio = document.getElementById('zoom-magnification-value').value;
        crosshairColorText = document.getElementById('zoom-crosshair-color-value').value;
        showTicks = document.getElementById('zoom-crosshair-ticks-value').checked;
        drawCrosshair();
        wpd.popup.close('zoom-settings-popup');
    }

    return {
        initZoom: init,
        setZoomImage: setZoomImage,
        setCoords: setCoords,
        setZoomRatio: setZoomRatio,
        getZoomRatio: getZoomRatio,
        getSize: getSize,
        showSettingsWindow: showSettingsWindow,
        applySettings: applySettings
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.BoundingBoxTool = class {
    constructor() {
        this._isDrawing = false;
        this._hasCropBox = false;
        this._isResizing = false;
        this._topImageCorner = null;
        this._topScreenCorner = null;
        this._moveTimer = null;
        this._screenPos = null;
        this._imagePos = null;
        this._hotspotCoords = null;
        this._resizingHotspot = '';
        this._resizeStartCoords = {
            x: 0,
            y: 0
        };
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._dpr = window.devicePixelRatio;
        this._showCenterPoint = false;
    }

    initBbox(bbox) {
        if (bbox == null) {
            return;
        }
        this._topImageCorner = {
            x: bbox.xmin,
            y: bbox.ymin,
        };
        this._imagePos = {
            x: bbox.xmax,
            y: bbox.ymax,
        };
        this._topScreenCorner = wpd.graphicsWidget.imageToScreenPx(this._topImageCorner.x, this._topImageCorner.y);
        this._screenPos = wpd.graphicsWidget.imageToScreenPx(this._imagePos.x, this._imagePos.y);
        this._hotspotCoords = this._getHotspotCoords();
        this._hasCropBox = true;
    }

    onAttach() {}

    onRemove() {
        wpd.graphicsWidget.resetHover();
    }

    onMouseDown(e, pos, imagePos) {
        if (!this._hasCropBox) {
            this._screenPos = pos;
            this._imagePos = imagePos;
            this._isDrawing = true;
            this._topImageCorner = imagePos;
            this._topScreenCorner = pos;
        } else {
            let hotspot = this._getHotspot(pos);
            if (hotspot != null) {
                // initiate resize/move action
                this._isResizing = true;
                this._resizeStartCoords = {
                    x: pos.x,
                    y: pos.y
                };
                this._resizingHotspot = hotspot;
            }
        }
    }

    onMouseMove(e, pos, imagePos) {
        if (this._isDrawing) {
            this._screenPos = pos;
            this._imagePos = imagePos;
            clearTimeout(this._moveTimer);
            this._moveTimer = setTimeout(() => {
                this._drawCropBox();
            }, 2);
        } else if (this._hasCropBox) {
            // reposition selected point (and others to match)
            let hotspot = this._isResizing ? this._resizingHotspot : this._getHotspot(pos);

            // set the appropriate cursor on hover or resize
            if (hotspot != null) {
                let cursor = "crosshair";
                if (hotspot === "n" || hotspot === "s") {
                    cursor = "ns-resize";
                } else if (hotspot == "e" || hotspot == "w") {
                    cursor = "ew-resize";
                } else if (hotspot == "nw" || hotspot == "se") {
                    cursor = "nwse-resize";
                } else if (hotspot == "ne" || hotspot == "sw") {
                    cursor = "nesw-resize";
                } else if (hotspot == "c") {
                    cursor = "move";
                }
                e.target.style.cursor = cursor;
            } else {
                e.target.style.cursor = "crosshair";
            }

            // resize or move based on hotspot
            if (this._isResizing) {
                let posDiff = {
                    x: pos.x - this._resizeStartCoords.x,
                    y: pos.y - this._resizeStartCoords.y
                };
                if (this._resizingHotspot == "n") {
                    this._topScreenCorner.y += posDiff.y;
                } else if (this._resizingHotspot == "s") {
                    this._screenPos.y += posDiff.y;
                } else if (this._resizingHotspot == "w") {
                    this._topScreenCorner.x += posDiff.x;
                } else if (this._resizingHotspot == "e") {
                    this._screenPos.x += posDiff.x;
                } else if (this._resizingHotspot == "nw") {
                    this._topScreenCorner.y += posDiff.y;
                    this._topScreenCorner.x += posDiff.x;
                } else if (this._resizingHotspot == "ne") {
                    this._topScreenCorner.y += posDiff.y;
                    this._screenPos.x += posDiff.x;
                } else if (this._resizingHotspot == "sw") {
                    this._screenPos.y += posDiff.y;
                    this._topScreenCorner.x += posDiff.x;
                } else if (this._resizingHotspot == "se") {
                    this._screenPos.y += posDiff.y;
                    this._screenPos.x += posDiff.x;
                } else if (this._resizingHotspot == "c") {
                    this._topScreenCorner.x += posDiff.x;
                    this._topScreenCorner.y += posDiff.y;
                    this._screenPos.x += posDiff.x;
                    this._screenPos.y += posDiff.y;
                }

                this._topImageCorner = wpd.graphicsWidget.screenToImagePx(this._topScreenCorner.x, this._topScreenCorner.y);
                this._imagePos = wpd.graphicsWidget.screenToImagePx(this._screenPos.x, this._screenPos.y);

                clearTimeout(this._moveTimer);
                this._moveTimer = setTimeout(() => {
                    this._drawCropBox();
                }, 2);

                this._resizeStartCoords = {
                    x: pos.x,
                    y: pos.y
                };
            }
        }
    }

    _drawCropBox() {
        wpd.graphicsWidget.resetHover();
        let ctx = this._ctx.hoverCtx;
        let topCanvasCorner = wpd.graphicsWidget.screenToCanvasPx(this._topScreenCorner.x, this._topScreenCorner.y);
        let canvasPos = wpd.graphicsWidget.screenToCanvasPx(this._screenPos.x, this._screenPos.y);

        ctx.strokeStyle = "rgb(0,0,0)";
        ctx.lineWidth = this._dpr;
        ctx.strokeRect(topCanvasCorner.x, topCanvasCorner.y,
            canvasPos.x - topCanvasCorner.x,
            canvasPos.y - topCanvasCorner.y);

        this._hotspotCoords = this._getHotspotCoords();

        ctx.fillStyle = "rgb(255,0,0)";
        ctx.strokeStyle = "rgb(255,255,255)";
        for (let pt of this._hotspotCoords) {
            ctx.beginPath();
            let canvasPt = wpd.graphicsWidget.screenToCanvasPx(pt.x, pt.y);
            ctx.arc(canvasPt.x, canvasPt.y, 4 * this._dpr, 0, 2 * Math.PI, true);
            ctx.fill();
            ctx.stroke();
        }

        if (this._showCenterPoint) {
            wpd.graphicsWidget.clearData();
            let oriDataCtx = this._ctx.oriDataCtx;
            let imagePt = {
                x: (this._topImageCorner.x + this._imagePos.x) / 2,
                y: (this._topImageCorner.y + this._imagePos.y) / 2,
            };
            oriDataCtx.fillStyle = "rgb(255,0,0)";
            oriDataCtx.strokeStyle = "rgb(255,255,255)";
            oriDataCtx.beginPath();
            oriDataCtx.arc(imagePt.x, imagePt.y, 4, 0, 2 * Math.PI, true);
            oriDataCtx.fill();
            oriDataCtx.stroke();
        }
    }

    onMouseUp(e, pos, imagePos) {
        this._finalizeDrawing();
        e.stopPropagation();
    }

    _finalizeDrawing() {
        clearTimeout(this._moveTimer);
        if (!this._isDrawing && !this._isResizing)
            return;

        this._isDrawing = false;
        this._isResizing = false;
        this._hasCropBox = true;
        this._drawCropBox();
        this.boundingBoxCompleted();
    }

    boundingBoxCompleted() {}

    _getHotspotCoords() {
        return [{
                x: this._topScreenCorner.x,
                y: this._topScreenCorner.y
            }, // nw
            {
                x: this._screenPos.x,
                y: this._topScreenCorner.y
            }, // ne
            {
                x: this._screenPos.x,
                y: this._screenPos.y
            }, // se
            {
                x: this._topScreenCorner.x,
                y: this._screenPos.y
            }, // sw
            {
                x: (this._topScreenCorner.x + this._screenPos.x) / 2,
                y: this._topScreenCorner.y
            }, // n
            {
                x: this._screenPos.x,
                y: (this._topScreenCorner.y + this._screenPos.y) / 2
            }, // e
            {
                x: (this._topScreenCorner.x + this._screenPos.x) / 2,
                y: this._screenPos.y
            }, // s
            {
                x: this._topScreenCorner.x,
                y: (this._topScreenCorner.y + this._screenPos.y) / 2
            }, // w
            {
                x: (this._topScreenCorner.x + this._screenPos.x) / 2,
                y: (this._topScreenCorner.y + this._screenPos.y) / 2
            } // c
        ];
    }

    // is the screenPos on an active hotspot? if yes, then return the type
    _getHotspot(screenPos) {
        let hotspots = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w', 'c'];
        let radius = 8; // distance from the center
        let pointCoords = this._hotspotCoords;
        for (let ptIdx = 0; ptIdx < pointCoords.length; ptIdx++) {
            let pt = pointCoords[ptIdx];
            let dist2 = (pt.x - screenPos.x) * (pt.x - screenPos.x) +
                (pt.y - screenPos.y) * (pt.y - screenPos.y);
            if (dist2 < radius * radius) {
                return hotspots[ptIdx];
            }
        }
        return null; // not on a hotspot
    }

    onMouseOut() {
        this._finalizeDrawing();
    }

    onDocumentMouseUp() {
        this._finalizeDrawing();
    }

    onRedraw() {
        if (this._hasCropBox) {
            // recalculate screen coordinates and redraw crop-box
            this._topScreenCorner =
                wpd.graphicsWidget.imageToScreenPx(this._topImageCorner.x, this._topImageCorner.y);
            this._screenPos = wpd.graphicsWidget.imageToScreenPx(this._imagePos.x, this._imagePos.y);
            this._drawCropBox();
        }
    }
}
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.TemplateMatcherBoxTool = class extends wpd.BoundingBoxTool {
    constructor(algo, autoDetector) {
        super();
        this._algo = algo;
        this._autoDetector = autoDetector;
        this._showCenterPoint = true;
    }

    onAttach() {
        super.onAttach();
        document.getElementById('template-selection-box-btn').classList.add('pressed-button');
        const tmpl = this._algo.getLastTemplate();
        if (tmpl != null) {
            this.initBbox(tmpl.originalBoundingBox);
            super._drawCropBox();
        }
    }

    onRemove() {
        this.boundingBoxCompleted();
        super.onRemove();
        document.getElementById('template-selection-box-btn').classList.remove('pressed-button');
    }

    boundingBoxCompleted() {
        if (this._topImageCorner == null) {
            return;
        }
        let bbox = {
            xmin: this._topImageCorner.x,
            ymin: this._topImageCorner.y,
            xmax: this._imagePos.x,
            ymax: this._imagePos.y
        };
        let tmpl = this._algo.extractTemplateFromBBox(this._autoDetector, bbox);
        console.log(tmpl);
    }
};

wpd.TemplateMatcherPointTool = class {
    constructor(algo, autoDetector) {
        this._algo = algo;
        this._autoDetector = autoDetector;
    }

    onMouseClick(ev, pos, imagePos) {
        console.log(imagePos);
        this._algo.setSeedPixel(imagePos);
        // force algo to find a template?
        wpd.graphicsWidget.clearData();
        const tmpl = this._algo.extractTemplate(this._autoDetector);
        console.log(tmpl);
        if (tmpl != null) {
            wpd.graphicsHelper.drawBox(tmpl.boundingBox, "rgb(0,255,0)");
            wpd.graphicsWidget.updateZoomToImagePosn(imagePos.x, imagePos.y);
        }
    }

    onAttach() {
        document.getElementById('template-selection-point-btn').classList.add('pressed-button');
        wpd.graphicsWidget.setRepainter(new wpd.TemplateMatcherRepainter(this._algo, this._mode));
    }

    onRemove() {
        document.getElementById('template-selection-point-btn').classList.remove('pressed-button');
    }
};

wpd.TemplateMatcherRepainter = class {
    constructor(algo, mode) {
        this.painterName = 'templateMatcherRepainter';
        this._algo = algo;
        this._mode = mode;
    }

    drawTemplate() {
        const templ = this._algo.getLastTemplate();
        if (templ != null) {
            wpd.graphicsHelper.drawBox(templ.boundingBox, "rgb(0,255,0)");
        }
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
        this.drawTemplate();
    }

    onRedraw() {
        this.drawTemplate();
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.drawTemplate();
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.AxesCornersTool = class {
    constructor(calibration, reloadTool) {
        this.pointCount = 0,
            this._calibration = calibration,
            this.isCapturingCorners = true;
        this.reloadTool = reloadTool;
        this._isGrabbing = false;
        this._grabPtIndex = -1;
        if (reloadTool) {
            this.pointCount = this._calibration.maxPointCount;
            this.isCapturingCorners = false;
        } else {
            this.pointCount = 0;
            this.isCapturingCorners = true;
            wpd.graphicsWidget.resetData();
        }
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._calibration.getCount() != this._calibration.maxPointCount) {
            return;
        }
        const ptIndex = this._calibration.findNearestPoint(imagePos.x, imagePos.y);
        if (ptIndex >= 0) {
            ev.target.style.cursor = this._isGrabbing ? "grabbing" : "grab";
        } else {
            ev.target.style.cursor = "crosshair";
        }

        if (this._isGrabbing) {
            // move this calibration point to the mouse location
            this._calibration.changePointPx(this._grabPtIndex, imagePos.x, imagePos.y);
            wpd.graphicsWidget.forceHandlerRepaint();
        }
    }

    onMouseDown(ev, pos, imagePos) {
        if (this._calibration.getCount() != this._calibration.maxPointCount) {
            return;
        }
        const ptIndex = this._calibration.findNearestPoint(imagePos.x, imagePos.y);
        if (ptIndex >= 0) {
            this._isGrabbing = true;
            this._grabPtIndex = ptIndex;
            this._calibration.unselectAll();
            this._calibration.selectPoint(ptIndex);
        }
    }

    onMouseUp(ev, pos, imagePos) {
        this._isGrabbing = false;
    }

    onMouseClick(ev, pos, imagePos) {
        if (this.isCapturingCorners) {
            this.pointCount = this.pointCount + 1;

            this._calibration.addPoint(imagePos.x, imagePos.y, 0, 0);
            this._calibration.unselectAll();
            this._calibration.selectPoint(this.pointCount - 1);
            wpd.graphicsWidget.forceHandlerRepaint();

            if (this.pointCount === this._calibration.maxPointCount) {
                this.isCapturingCorners = false;
                wpd.alignAxes.calibrationCompleted();
            }
            wpd.graphicsWidget.updateZoomOnEvent(ev);
        } else {
            this._calibration.unselectAll();
            // cal.selectNearestPoint(imagePos.x,
            // imagePos.y, 15.0/wpd.graphicsWidget.getZoomRatio());
            this._calibration.selectNearestPoint(imagePos.x, imagePos.y);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomOnEvent(ev);
        }
    }

    onKeyDown(ev) {
        if (this._calibration.getSelectedPoints().length === 0) {
            return;
        }

        let selPoint = this._calibration.getPoint(this._calibration.getSelectedPoints()[0]);
        let pointPx = selPoint.px;
        let pointPy = selPoint.py;
        let stepSize = ev.shiftKey === true ? 5 / wpd.graphicsWidget.getZoomRatio() :
            0.5 / wpd.graphicsWidget.getZoomRatio();

        // rotate to current rotation
        const currentRotation = wpd.graphicsWidget.getRotation();
        let {
            x,
            y
        } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx, pointPy);

        if (wpd.keyCodes.isUp(ev.keyCode)) {
            y = y - stepSize;
        } else if (wpd.keyCodes.isDown(ev.keyCode)) {
            y = y + stepSize;
        } else if (wpd.keyCodes.isLeft(ev.keyCode)) {
            x = x - stepSize;
        } else if (wpd.keyCodes.isRight(ev.keyCode)) {
            x = x + stepSize;
        } else {
            return;
        }

        // rotate back to original rotation
        ({
            x,
            y
        } = wpd.graphicsWidget.getRotatedCoordinates(currentRotation, 0, x, y));

        this._calibration.changePointPx(this._calibration.getSelectedPoints()[0], x, y);
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomToImagePosn(x, y);
        ev.preventDefault();
        ev.stopPropagation();
    }
};

wpd.AlignmentCornersRepainter = class {
    constructor(calibration, axesTypeString) {
        this._calibration = calibration;
        this.painterName = 'AlignmentCornersReptainer';
        this._axesTypeString = axesTypeString;
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.onRedraw();
    }

    onRedraw() {
        if (this._calibration == null) {
            return;
        }

        this.drawAxes();

        for (let i = 0; i < this._calibration.getCount(); i++) {
            let imagePos = this._calibration.getPoint(i);
            let imagePx = {
                x: imagePos.px,
                y: imagePos.py
            };

            let fillStyle = "rgba(200,0,0,1)";
            if (this._calibration.isPointSelected(i)) {
                fillStyle = "rgba(0,200,0,1)";
            }

            wpd.graphicsHelper.drawPoint(imagePx, fillStyle, this._calibration.labels[i],
                this._calibration.labelPositions[i]);
        }
    }

    drawAxes() {
        if (this._axesTypeString === "xy") {
            if (this._calibration.getCount() === 4) {
                let x1 = this._calibration.getPoint(0);
                let x2 = this._calibration.getPoint(1);
                let y1 = this._calibration.getPoint(2);
                let y2 = this._calibration.getPoint(3);
                wpd.graphicsHelper.drawLine({
                    x: x1.px,
                    y: x1.py
                }, {
                    x: x2.px,
                    y: x2.py
                }, "rgba(200,0,0,0.3)");
                wpd.graphicsHelper.drawLine({
                    x: y1.px,
                    y: y1.py
                }, {
                    x: y2.px,
                    y: y2.py
                }, "rgba(0,200,0,0.3)");
            }
        }

        if (this._axesTypeString === "bar") {
            if (this._calibration.getCount() === 2) {
                let p1 = this._calibration.getPoint(0);
                let p2 = this._calibration.getPoint(1);
                wpd.graphicsHelper.drawLine({
                    x: p1.px,
                    y: p1.py
                }, {
                    x: p2.px,
                    y: p2.py
                }, "rgba(200,0,0,0.3)");
            }
        }

        if (this._axesTypeString === "ternary") {
            if (this._calibration.getCount() === 3) {
                let a = this._calibration.getPoint(0);
                let b = this._calibration.getPoint(1);
                let c = this._calibration.getPoint(2);
                wpd.graphicsHelper.drawLine({
                    x: a.px,
                    y: a.py
                }, {
                    x: b.px,
                    y: b.py
                }, "rgba(200,0,0,0.3)");
                wpd.graphicsHelper.drawLine({
                    x: b.px,
                    y: b.py
                }, {
                    x: c.px,
                    y: c.py
                }, "rgba(0,200,0,0.3)");
                wpd.graphicsHelper.drawLine({
                    x: c.px,
                    y: c.py
                }, {
                    x: a.px,
                    y: a.py
                }, "rgba(0,0,200,0.3)");
            }
        }
    }
};

wpd.CircularChartRecorderAlignmentRepainter = class {
    _calibration = null;
    painterName = 'CircularChartRecorderAlignmentRepainter';

    constructor(calibration) {
        this._calibration = calibration;
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.onRedraw();
    }

    onRedraw() {
        if (this._calibration == null) {
            return;
        }
        for (let i = 0; i < this._calibration.getCount(); i++) {
            let imagePos = this._calibration.getPoint(i);
            let imagePx = {
                x: imagePos.px,
                y: imagePos.py
            };

            let fillStyle = "rgba(200,0,0,1)";
            if (this._calibration.isPointSelected(i)) {
                fillStyle = "rgba(0,200,0,1)";
            }
            wpd.graphicsHelper.drawPoint(imagePx, fillStyle, this._calibration.labels[i], this._calibration.labelPositions[i]);
        }

        // draw chart and pen circles
        if (this._calibration.getCount() == 5) {
            let cp = [];
            for (let i = 0; i < 5; i++) {
                cp.push(this._calibration.getPoint(i));
            }
            let penArcPts = [
                [cp[0].px, cp[0].py],
                [cp[1].px, cp[1].py],
                [cp[2].px, cp[2].py]
            ];
            let chartPts = [
                [cp[2].px, cp[2].py],
                [cp[3].px, cp[3].py],
                [cp[4].px, cp[4].py]
            ];
            let penCircle = wpd.getCircleFrom3Pts(penArcPts);
            let chartCircle = wpd.getCircleFrom3Pts(chartPts);
            wpd.graphicsHelper.drawCircle(penCircle, "rgba(0,200,0,0.5)");
            wpd.graphicsHelper.drawCircle(chartCircle, "rgba(200,0,0,1)");
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.ColorPickerTool = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
    }

    onMouseClick(ev, pos, imagePos) {
        const pixData = this._ctx.oriImageCtx.getImageData(imagePos.x, imagePos.y, 1, 1);
        let ir = pixData.data[0];
        let ig = pixData.data[1];
        let ib = pixData.data[2];
        const ia = pixData.data[3];
        if (ia === 0) { // for transparent color, assume white RGB
            ir = 255;
            ig = 255;
            ib = 255;
        }
        this.onComplete([ir, ig, ib]);
    }

    onComplete(col) {}
};

wpd.ColorFilterRepainter = class {
    constructor() {
        this.painterName = 'colorFilterRepainter';
    }

    onRedraw() {
        const ds = wpd.tree.getActiveDataset();
        const autoDetector = wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
        wpd.colorSelectionWidget.paintFilteredColor(autoDetector.binaryData, autoDetector.mask);
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.graphicsHelper = (function() {
    // imagePx - relative to original image
    // fillStyle - e.g. "rgb(200,0,0)"
    // label - e.g. "Bar 0"
    // position - "N", "E", "S" (default), or "W"
    function drawPoint(imagePx, fillStyle, label, position) {
        const canvasPx = wpd.graphicsWidget.imageToCanvasPx(imagePx.x, imagePx.y);
        const ctx = wpd.graphicsWidget.getAllContexts();
        const dpr = window.devicePixelRatio;
        let labelWidth = 1;
        let imageHeight = wpd.graphicsWidget.getImageSize().height;

        if (label != null) {
            // Display Data Canvas Layer
            ctx.dataCtx.font = (dpr === 1) ? "15px sans-serif" : "32px sans-serif";
            labelWidth = ctx.dataCtx.measureText(label).width;
            ctx.dataCtx.fillStyle = "rgba(255, 255, 255, 0.5)";

            // Original Image Data Canvas Layer
            // No translucent background for text here.
            ctx.oriDataCtx.font = "15px sans-serif";
            ctx.oriDataCtx.fillStyle = fillStyle;

            // Switch for both canvases
            switch (position) {
                case "N":
                case "n":
                    ctx.dataCtx.fillRect(canvasPx.x - 13 * dpr, canvasPx.y - 24 * dpr, labelWidth + 5 * dpr, 35 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x - 10 * dpr, canvasPx.y - 7 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x - 10, imagePx.y - 7);
                    break;
                case "E":
                case "e":
                    ctx.dataCtx.fillRect(canvasPx.x - 7 * dpr, canvasPx.y - 16 * dpr, labelWidth + 17 * dpr, 26 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x + 7 * dpr, canvasPx.y + 5 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x + 7, imagePx.y + 5);
                    break;
                case "W":
                case "w":
                    ctx.dataCtx.fillRect(canvasPx.x - labelWidth - 10 * dpr, canvasPx.y - 16 * dpr, labelWidth + 17 * dpr,
                        26 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x - labelWidth - 7 * dpr, canvasPx.y + 5 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x - labelWidth - 7, imagePx.y + 5);
                    break;
                default:
                    ctx.dataCtx.fillRect(canvasPx.x - 13 * dpr, canvasPx.y - 8 * dpr, labelWidth + 5 * dpr, 35 * dpr);
                    ctx.dataCtx.fillStyle = fillStyle;
                    ctx.dataCtx.fillText(label, canvasPx.x - 10 * dpr, canvasPx.y + 18 * dpr);
                    ctx.oriDataCtx.fillText(label, imagePx.x - 10, imagePx.y + 18);
            }
        }

        // Display Data Canvas Layer
        ctx.dataCtx.beginPath();
        ctx.dataCtx.fillStyle = fillStyle;
        ctx.dataCtx.strokeStyle = "rgb(255, 255, 255)";
        ctx.dataCtx.arc(canvasPx.x, canvasPx.y, 4 * dpr, 0, 2.0 * Math.PI, true);
        ctx.dataCtx.fill();
        ctx.dataCtx.stroke();

        // Original Image Data Canvas Layer
        ctx.oriDataCtx.beginPath();
        ctx.oriDataCtx.fillStyle = fillStyle;
        ctx.oriDataCtx.strokeStyle = "rgb(255, 255, 255)";
        ctx.oriDataCtx.arc(imagePx.x, imagePx.y, 3, 0, 2.0 * Math.PI,
            true);
        ctx.oriDataCtx.fill();
        ctx.oriDataCtx.stroke();
    }

    function drawCircle(circleInfo, strokeStyle) {
        const dpr = window.devicePixelRatio;
        let canvasPx = wpd.graphicsWidget.imageToCanvasPx(circleInfo.x0, circleInfo.y0);
        let canvasRadius = wpd.graphicsWidget.imageToCanvasLength(circleInfo.radius);
        let ctx = wpd.graphicsWidget.getAllContexts();

        ctx.dataCtx.beginPath();
        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = 2 * dpr;
        ctx.dataCtx.arc(canvasPx.x, canvasPx.y, canvasRadius, 0, 2.0 * Math.PI, false);
        ctx.dataCtx.stroke();

        ctx.oriDataCtx.beginPath();
        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.lineWidth = 2;
        ctx.oriDataCtx.arc(circleInfo.x0, circleInfo.y0, circleInfo.radius, 0, 2.0 * Math.PI, false);
        ctx.oriDataCtx.stroke();
    }

    function drawBox(bbox, strokeStyle) {
        const dpr = window.devicePixelRatio;
        const ctx = wpd.graphicsWidget.getAllContexts();
        const canvasPx0 = wpd.graphicsWidget.imageToCanvasPx(bbox.xmin, bbox.ymin);
        const canvasPx1 = wpd.graphicsWidget.imageToCanvasPx(bbox.xmax, bbox.ymax);

        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = dpr;
        ctx.dataCtx.strokeRect(canvasPx0.x, canvasPx0.y, canvasPx1.x - canvasPx0.x, canvasPx1.y - canvasPx0.y);

        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.strokeRect(bbox.xmin, bbox.ymin, bbox.xmax - bbox.xmin, bbox.ymax - bbox.ymin);
    }

    function drawLine(p1, p2, strokeStyle) {
        const dpr = window.devicePixelRatio;
        const ctx = wpd.graphicsWidget.getAllContexts();
        const canvasP1 = wpd.graphicsWidget.imageToCanvasPx(p1.x, p1.y);
        const canvasP2 = wpd.graphicsWidget.imageToCanvasPx(p2.x, p2.y);

        ctx.dataCtx.beginPath();
        ctx.dataCtx.strokeStyle = strokeStyle;
        ctx.dataCtx.lineWidth = 3 * dpr;
        ctx.dataCtx.moveTo(canvasP1.x, canvasP1.y);
        ctx.dataCtx.lineTo(canvasP2.x, canvasP2.y);
        ctx.dataCtx.stroke();

        ctx.oriDataCtx.beginPath();
        ctx.oriDataCtx.strokeStyle = strokeStyle;
        ctx.oriDataCtx.lineWidth = 2;
        ctx.oriDataCtx.moveTo(p1.x, p1.y);
        ctx.oriDataCtx.lineTo(p2.x, p2.y);
        ctx.oriDataCtx.stroke();
    }

    return {
        drawPoint: drawPoint,
        drawCircle: drawCircle,
        drawBox: drawBox,
        drawLine: drawLine
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.GridColorFilterRepainter = class {
    constructor() {
        this.painterName = 'gridColorFilterRepainter';
    }

    onRedraw() {
        const autoDetector = wpd.appData.getPlotData().getGridDetectionData();
        wpd.colorSelectionWidget.paintFilteredColor(autoDetector.binaryData,
            autoDetector.gridMask.pixels);
    }
};

// TODO: Think of reusing mask.js code here
wpd.GridBoxTool = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._isDrawing = false;
        this._topImageCorner = null;
        this._topScreenCorner = null;
        this._moveTimer = null;
        this._screenPos = null;
        this._mouseOutPos = null;
        this._mouseOutImagePos = null;
    }

    _mouseMoveHandler() {
        wpd.graphicsWidget.resetHover();
        const topCanvasCorner = wpd.graphicsWidget.screenToCanvasPx(
            this._topScreenCorner.x, this._topScreenCorner.y);
        const canvasPos = wpd.graphicsWidget.screenToCanvasPx(
            this._screenPos.x, this._screenPos.y);
        this._ctx.hoverCtx.strokeStyle = "rgb(0,0,0)";
        this._ctx.hoverCtx.strokeRect(topCanvasCorner.x, topCanvasCorner.y,
            canvasPos.x - topCanvasCorner.x,
            canvasPos.y - topCanvasCorner.y);
    }

    _mouseUpHandler(ev, pos, imagePos) {
        if (this._isDrawing === false) {
            return;
        }
        clearTimeout(this._moveTimer);
        this._isDrawing = false;
        wpd.graphicsWidget.resetHover();
        const topCanvasCorner = wpd.graphicsWidget.screenToCanvasPx(
            this._topScreenCorner.x, this._topScreenCorner.y);
        const canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
        this._ctx.dataCtx.fillStyle = "rgba(255,255,0,0.8)";
        this._ctx.dataCtx.fillRect(topCanvasCorner.x, topCanvasCorner.y,
            canvasPos.x - topCanvasCorner.x, canvasPos.y - topCanvasCorner.y);
        this._ctx.oriDataCtx.fillStyle = "rgba(255,255,0,0.8)";
        this._ctx.oriDataCtx.fillRect(this._topImageCorner.x, this._topImageCorner.y,
            imagePos.x - this._topImageCorner.x,
            imagePos.y - this._topImageCorner.y);
    }

    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.GridMaskPainter());
        document.getElementById('grid-mask-box').classList.add('pressed-button');
        document.getElementById('grid-mask-view').classList.add('pressed-button');
    }

    onMouseDown(ev, pos, imagePos) {
        if (this._isDrawing === true)
            return;
        this._isDrawing = true;
        this._topImageCorner = imagePos;
        this._topScreenCorner = pos;
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isDrawing === false)
            return;
        this._screenPos = pos;
        clearTimeout(this._moveTimer);
        this._moveTimer = setTimeout(() => this._mouseMoveHandler(), 2);
    }

    onMouseOut(ev, pos, imagePos) {
        if (this._isDrawing === true) {
            clearTimeout(this._moveTimer);
            this._mouseOutPos = pos;
            this._mouseOutImagePos = imagePos;
        }
    }

    onDocumentMouseUp(ev, pos, imagePos) {
        if (this._mouseOutPos != null && this._mouseOutImagePos != null) {
            this._mouseUpHandler(ev, this._mouseOutPos, this._mouseOutImagePos);
        } else {
            this._mouseUpHandler(ev, pos, imagePos);
        }
        this._mouseOutPos = null;
        this._mouseOutImagePos = null;
    }

    onMouseUp(ev, pos, imagePos) {
        this._mouseUpHandler(ev, pos, imagePos);
    }

    onRemove() {
        document.getElementById('grid-mask-box').classList.remove('pressed-button');
        document.getElementById('grid-mask-view').classList.remove('pressed-button');
        wpd.gridDetection.grabMask();
    }
};

wpd.GridViewMaskTool = class {
    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.GridMaskPainter());
        document.getElementById('grid-mask-view').classList.add('pressed-button');
    }

    onRemove() {
        document.getElementById('grid-mask-view').classList.remove('pressed-button');
        wpd.gridDetection.grabMask();
    }
};

wpd.GridMaskPainter = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._autoDetector = wpd.appData.getPlotData().getGridDetectionData();
        this.painterName = 'gridMaskPainter';
    }

    _painter() {
        if (this._autoDetector.gridMask.pixels == null ||
            this._autoDetector.gridMask.pixels.size === 0) {
            return;
        }

        const imageSize = wpd.graphicsWidget.getImageSize();
        const imgData = this._ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        for (let img_index of this._autoDetector.gridMask.pixels) {
            imgData.data[img_index * 4] = 255;
            imgData.data[img_index * 4 + 1] = 255;
            imgData.data[img_index * 4 + 2] = 0;
            imgData.data[img_index * 4 + 3] = 200;
        }

        this._ctx.oriDataCtx.putImageData(imgData, 0, 0);
        wpd.graphicsWidget.copyImageDataLayerToScreen();
    }

    onRedraw() {
        wpd.gridDetection.grabMask();
        this._painter();
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
        this._painter();
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.CropTool = class extends wpd.BoundingBoxTool {

    constructor() {
        super();
    }

    onAttach() {
        document.getElementById('image-editing-crop').classList.add('pressed-button');
    }

    onRemove() {
        super.onRemove();
        document.getElementById('image-editing-crop').classList.remove('pressed-button');
    }


    onKeyDown(e) {
        let isEsc = wpd.keyCodes.isEsc(e.keyCode);
        let isEnter = wpd.keyCodes.isEnter(e.keyCode);
        if (isEsc || isEnter) {
            this._isDrawing = false;
            wpd.graphicsWidget.resetHover();
        }

        if (isEsc) {
            this._hasCropBox = false;
        }

        if (isEnter && this._hasCropBox) {
            // execute the crop action
            let cropAction = new wpd.CropImageAction(this._topImageCorner.x, this._topImageCorner.y,
                this._imagePos.x, this._imagePos.y);
            wpd.appData.getUndoManager().insertAction(cropAction);
            cropAction.execute();
        }

        e.preventDefault();
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.imageOps = (function() {
    function hflipOp(idata, iwidth, iheight) {
        var rowi, coli, index, mindex, tval, p;
        for (rowi = 0; rowi < iheight; rowi++) {
            for (coli = 0; coli < iwidth / 2; coli++) {
                index = 4 * (rowi * iwidth + coli);
                mindex = 4 * ((rowi + 1) * iwidth - (coli + 1));
                for (p = 0; p < 4; p++) {
                    tval = idata.data[index + p];
                    idata.data[index + p] = idata.data[mindex + p];
                    idata.data[mindex + p] = tval;
                }
            }
        }
        return {
            imageData: idata,
            width: iwidth,
            height: iheight
        };
    }

    function vflipOp(idata, iwidth, iheight) {
        var rowi, coli, index, mindex, tval, p;
        for (rowi = 0; rowi < iheight / 2; rowi++) {
            for (coli = 0; coli < iwidth; coli++) {
                index = 4 * (rowi * iwidth + coli);
                mindex = 4 * ((iheight - 1 - rowi) * iwidth + coli);
                for (p = 0; p < 4; p++) {
                    tval = idata.data[index + p];
                    idata.data[index + p] = idata.data[mindex + p];
                    idata.data[mindex + p] = tval;
                }
            }
        }
        return {
            imageData: idata,
            width: iwidth,
            height: iheight
        };
    }

    function hflip() {
        wpd.graphicsWidget.runImageOp(hflipOp);
    }

    function vflip() {
        wpd.graphicsWidget.runImageOp(vflipOp);
    }

    return {
        hflip: hflip,
        vflip: vflip
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.keyCodes = {
    isUp: function(code) {
        return code === 38;
    },
    isDown: function(code) {
        return code === 40;
    },
    isLeft: function(code) {
        return code === 37;
    },
    isRight: function(code) {
        return code === 39;
    },
    isTab: function(code) {
        return code === 9;
    },
    isDel: function(code) {
        return code === 46;
    },
    isBackspace: function(code) {
        return code === 8;
    },
    isAlphabet: function(code, alpha) {
        if (code > 90 || code < 65) {
            return false;
        }
        return String.fromCharCode(code).toLowerCase() === alpha;
    },
    isPeriod: function(code) {
        return code === 190;
    },
    isComma: function(code) {
        return code === 188;
    },
    isEnter: function(code) {
        return code === 13;
    },
    isEsc: function(code) {
        return code === 27;
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.ManualSelectionTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
    }

    onAttach() {
        document.getElementById('manual-select-button').classList.add('pressed-button');
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));

        // show point group controls if set
        if (this._dataset.hasPointGroups()) {
            wpd.pointGroups.showControls();
            wpd.pointGroups.refreshControls();
        }
    }

    onMouseClick(ev, pos, imagePos) {
        const addPixelArgs = [imagePos.x, imagePos.y];
        const hasPointGroups = this._dataset.hasPointGroups();

        const tupleIndex = wpd.pointGroups.getCurrentTupleIndex();
        const groupIndex = wpd.pointGroups.getCurrentGroupIndex();

        // handle bar axes labels
        let pointLabel = null;
        if (this._axes.dataPointsHaveLabels) {
            // only add a label if:
            // 1. point groups do not exist, or
            // 2. current group is a primary group (i.e. index 0)
            if (!hasPointGroups || groupIndex === 0) {
                const mkeys = this._dataset.getMetadataKeys();
                const labelKey = "label";

                // update metadata keys on the dataset, if necessary
                if (mkeys == null || !mkeys.length) {
                    // first metadata entry
                    this._dataset.setMetadataKeys([labelKey]);
                } else if (mkeys.indexOf(labelKey) < 0) {
                    // first label entry (existing metadata)
                    this._dataset.setMetadataKeys([labelKey, ...mkeys]);
                }

                // generate label
                let count = this._dataset.getCount();
                if (hasPointGroups) {
                    if (tupleIndex === null) {
                        count = this._dataset.getTupleCount();
                    } else {
                        count = tupleIndex;
                    }
                }
                pointLabel = this._axes.dataPointsLabelPrefix + count;

                // include label as point metadata
                addPixelArgs.push({
                    [labelKey]: pointLabel
                });
            }
        }

        // add the pixel to the dataset
        const index = this._dataset.addPixel(...addPixelArgs);

        // draw the point
        wpd.graphicsHelper.drawPoint(imagePos, this._dataset.colorRGB.toRGBString(), pointLabel);

        // update point group data
        if (hasPointGroups) {
            if (tupleIndex === null && groupIndex === 0) {
                // record the point as a new tuple
                const newTupleIndex = this._dataset.addTuple(index);
                wpd.pointGroups.setCurrentTupleIndex(newTupleIndex);
            } else {
                this._dataset.addToTupleAt(tupleIndex, groupIndex, index);
            }

            // switch to next point group
            wpd.pointGroups.nextGroup();
        }

        wpd.graphicsWidget.updateZoomOnEvent(ev);
        wpd.dataPointCounter.setCount(this._dataset.getCount());

        // If shiftkey was pressed while clicking on a point that has a label (e.g. bar charts),
        // then show a popup to edit the label
        if (this._axes.dataPointsHaveLabels && ev.shiftKey) {
            wpd.dataPointLabelEditor.show(this._dataset, this._dataset.getCount() - 1, this);
        }

        // dispatch point add event
        wpd.events.dispatch("wpd.dataset.point.add", {
            axes: this._axes,
            dataset: this._dataset,
            index: index
        });
    }

    onRemove() {
        document.getElementById('manual-select-button').classList.remove('pressed-button');

        // hide point group controls if set
        if (this._dataset.hasPointGroups()) {
            wpd.pointGroups.hideControls();
        }
    }

    onKeyDown(ev) {
        const lastPtIndex = this._dataset.getCount() - 1;
        const lastPt = this._dataset.getPixel(lastPtIndex);
        const stepSize = 0.5 / wpd.graphicsWidget.getZoomRatio();

        // rotate to current rotation
        const currentRotation = wpd.graphicsWidget.getRotation();
        let {
            x,
            y
        } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, lastPt.x, lastPt.y);

        if (wpd.keyCodes.isUp(ev.keyCode)) {
            y = y - stepSize;
        } else if (wpd.keyCodes.isDown(ev.keyCode)) {
            y = y + stepSize;
        } else if (wpd.keyCodes.isLeft(ev.keyCode)) {
            x = x - stepSize;
        } else if (wpd.keyCodes.isRight(ev.keyCode)) {
            x = x + stepSize;
        } else if (wpd.keyCodes.isComma(ev.keyCode)) {
            wpd.pointGroups.previousGroup();
            return;
        } else if (wpd.keyCodes.isPeriod(ev.keyCode)) {
            wpd.pointGroups.nextGroup();
            return;
        } else if (ev.altKey && ev.keyCode === 69 && wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
            return;
        } else {
            return;
        }

        // rotate back to original rotation
        ({
            x,
            y
        } = wpd.graphicsWidget.getRotatedCoordinates(currentRotation, 0, x, y));

        this._dataset.setPixelAt(lastPtIndex, x, y);
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomToImagePosn(lastPt.x, lastPt.y);
        ev.preventDefault();
    }
};

wpd.DeleteDataPointTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
    }

    onAttach() {
        document.getElementById('delete-point-button').classList.add('pressed-button');
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));
    }

    onMouseClick(ev, pos, imagePos) {
        const tupleCallback = (imagePos, index) => {
            const tupleIndex = this._dataset.getTupleIndex(index);

            if (tupleIndex > -1) {
                const indexes = this._dataset.getTuple(tupleIndex);

                // sort indexes in descending order for removal
                const indexesDesc = [...indexes].filter(i => i !== null).sort((a, b) => b - a);

                // remove each data point in tuple
                indexesDesc.forEach(idx => {
                    this._dataset.removePixelAtIndex(idx);
                    // update pixel references in tuples
                    this._dataset.refreshTuplesAfterPixelRemoval(idx);
                });

                // remove tuple
                this._dataset.removeTuple(tupleIndex);

                // update current tuple index pointer
                wpd.pointGroups.previousGroup();

                finalCallback(indexes);
            } else {
                // if tuple does not exist, just remove the pixel
                finalCallback([this._dataset.removeNearestPixel(imagePos.x, imagePos.y)]);
            }
        };

        const pointCallback = (imagePos) => {
            const index = this._dataset.removeNearestPixel(imagePos.x, imagePos.y);

            // remove data point index references from tuples
            const tupleIndex = this._dataset.getTupleIndex(index);

            if (tupleIndex > -1) {
                this._dataset.removeFromTupleAt(tupleIndex, index);

                // update pixel references in tuples
                this._dataset.refreshTuplesAfterPixelRemoval(index);

                // remove tuple if no point index references left in tuple
                if (this._dataset.isTupleEmpty(tupleIndex)) {
                    this._dataset.removeTuple(tupleIndex);
                }

                // update current tuple index pointer
                wpd.pointGroups.previousGroup();
            }

            finalCallback([index]);
        };

        const finalCallback = (indexes) => {
            wpd.graphicsWidget.resetData();
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomOnEvent(ev);
            wpd.dataPointCounter.setCount(this._dataset.getCount());

            // dispatch point delete event
            indexes.forEach(index => {
                wpd.events.dispatch("wpd.dataset.point.delete", {
                    axes: this._axes,
                    dataset: this._dataset,
                    index: index
                });
            });
        };

        // handle point tuple deletion
        if (this._dataset.hasPointGroups()) {
            const index = this._dataset.findNearestPixel(imagePos.x, imagePos.y);

            if (index > -1) {
                // display tuple deletion confirmation popup if point groups exist
                wpd.pointGroups.showDeleteTuplePopup(
                    tupleCallback.bind(null, imagePos, index),
                    pointCallback.bind(null, imagePos)
                );
            }
        } else {
            pointCallback(imagePos);
        }
    }

    onKeyDown(ev) {
        if (ev.altKey && ev.keyCode === 69 && wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
        }
    }

    onRemove() {
        document.getElementById('delete-point-button').classList.remove('pressed-button');
    }
};

wpd.MultipleDatasetRepainter = class {
    constructor(axesList, datasetList) {
        this.painterName = "multipleDatasetsRepainter";
        this._datasetList = datasetList;
        this._axesList = axesList;

        // TODO: for each dataset, create a separate DataPointsRepainter
        this._datasetRepainters = [];
        for (let [dsIdx, ds] of datasetList.entries()) {
            let dsAxes = axesList[dsIdx];
            this._datasetRepainters.push(new wpd.DataPointsRepainter(dsAxes, ds));
        }
    }

    drawPoints() {
        for (let dsRepainter of this._datasetRepainters) {
            dsRepainter.drawPoints();
        }
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
        this.drawPoints();
    }

    onRedraw() {
        this.drawPoints();
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.drawPoints();
    }
};

wpd.DataPointsRepainter = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
        this.painterName = 'dataPointsRepainter';
    }

    drawPoints() {
        let mkeys = this._dataset.getMetadataKeys();
        let hasLabels = false;

        if (this._axes == null) {
            return; // this can happen when removing widgets when a new file is loaded:
        }

        if (this._axes.dataPointsHaveLabels && mkeys != null && mkeys[0] === 'label') {
            hasLabels = true;
        }

        for (let dindex = 0; dindex < this._dataset.getCount(); dindex++) {
            let imagePos = this._dataset.getPixel(dindex);
            let isSelected = this._dataset.getSelectedPixels().indexOf(dindex) >= 0;

            let fillStyle = isSelected ? "rgb(0,200,0)" : this._dataset.colorRGB.toRGBString();

            if (hasLabels) {
                let pointLabel = null;
                if (this._dataset.hasPointGroups()) {
                    // with point groups, bar labels only apply to points in the primary group (i.e. index 0)
                    const tupleIndex = this._dataset.getTupleIndex(dindex);
                    const groupIndex = this._dataset.getPointGroupIndexInTuple(tupleIndex, dindex);
                    if (groupIndex <= 0) {
                        if (imagePos.metadata !== undefined) {
                            pointLabel = imagePos.metadata.label;
                        }
                        const index = tupleIndex > -1 ? tupleIndex : dindex;
                        if (pointLabel == null) {
                            pointLabel = this._axes.dataPointsLabelPrefix + index;
                        }
                    }
                } else {
                    pointLabel = imagePos.metadata.label;
                    if (pointLabel == null) {
                        pointLabel = this._axes.dataPointsLabelPrefix + dindex;
                    }
                }
                wpd.graphicsHelper.drawPoint(imagePos, fillStyle, pointLabel);
            } else {
                wpd.graphicsHelper.drawPoint(imagePos, fillStyle);
            }
        }
    }

    onAttach() {
        wpd.graphicsWidget.resetData();
        this.drawPoints();
    }

    onRedraw() {
        this.drawPoints();
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        //this.drawPoints();
    }
};

wpd.AdjustDataPointTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
        this._$button = document.getElementById('manual-adjust-button');
        this._$overrideSection = document.getElementById('value-overrides-controls');
        this._$overrideButton = document.getElementById('override-data-values');

        // multi-select box
        this._isMouseDown = false;
        this._isSelecting = false;
        this._drawTimer = null;
        this._p1 = null;
        this._p2 = null;
        this._imageP1 = null;
        this._imageP2 = null;
    }

    onAttach() {
        this._$button.classList.add('pressed-button');
        this._$overrideButton.classList.remove('pressed-button');
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));
        wpd.toolbar.show('adjustDataPointsToolbar');
    }

    onRemove() {
        this._dataset.unselectAll();
        wpd.graphicsWidget.forceHandlerRepaint();
        this._$button.classList.remove('pressed-button');
        wpd.toolbar.clear();

        // hide override section
        this._$overrideSection.hidden = true;
    }

    onMouseDown(ev, pos, imagePos) {
        this._isMouseDown = true;

        // record the first selection rectangle point
        this._p1 = pos;
        this._imageP1 = imagePos;

        // unselect everything
        this._dataset.unselectAll();
    }

    onMouseUp(ev, pos) {
        if (this._isSelecting === true) {
            // reset hover context to remove selection box drawing
            wpd.graphicsWidget.resetHover();

            // select points within the selection rectangle
            this._dataset.selectPixelsInRectangle(this._imageP1, this._imageP2);
            this._onSelect(ev, this._dataset.getSelectedPixels());

            // clear the draw timer
            clearTimeout(this._drawTimer);

            // push these reset statements to the bottom of the events message queue
            setTimeout(() => {
                this._isSelecting = false;
                this._isMouseDown = false;
                this._p1 = null;
                this._p2 = null;

                // reset hover context to remove previous selection box
                wpd.graphicsWidget.resetHover();
            });
        } else {
            this._isMouseDown = false;
            this._p1 = null;
            this._p2 = null;

            // reset hover context to remove previous selection box
            wpd.graphicsWidget.resetHover();
        }
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isMouseDown === true) {
            this._isSelecting = true;

            // record the new position as the second selection rectangle point
            this._p2 = pos;
            this._imageP2 = imagePos;

            // refresh the selection rectangle every 1 ms
            clearTimeout(this._drawTimer);
            this._drawTimer = setTimeout(() => {
                this._drawSelectionBox();
            }, 1);
        }
    }

    _drawSelectionBox() {
        // reset hover context to remove previous selection box
        wpd.graphicsWidget.resetHover();

        // fetch the hover context
        const ctx = wpd.graphicsWidget.getAllContexts().hoverCtx;

        // draw a black rectangle
        if (this._p1 != null && this._p2 != null) {
            const canvasP1 = wpd.graphicsWidget.screenToCanvasPx(this._p1.x, this._p1.y);
            const canvasP2 = wpd.graphicsWidget.screenToCanvasPx(this._p2.x, this._p2.y);

            ctx.strokeStyle = 'rgb(0,0,0)';
            ctx.strokeRect(
                canvasP1.x,
                canvasP1.y,
                canvasP2.x - canvasP1.x,
                canvasP2.y - canvasP1.y
            );
        }
    }

    _onSelect(ev, pixelIndexes) {
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomOnEvent(ev);
        this.toggleOverrideSection(pixelIndexes);
        wpd.events.dispatch("wpd.dataset.point.select", {
            axes: this._axes,
            dataset: this._dataset,
            indexes: pixelIndexes
        });
    }

    onMouseClick(ev, pos, imagePos) {
        if (this._isSelecting === false) {
            this._dataset.unselectAll();
            const pixelIndex = this._dataset.selectNearestPixel(imagePos.x, imagePos.y);
            this._onSelect(ev, [pixelIndex]);
        }
    }

    onKeyDown(ev) {
        if (ev.altKey && ev.keyCode === 69 && wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
            return;
        }

        const selIndexes = this._dataset.getSelectedPixels();

        if (selIndexes.length < 1) {
            return;
        }

        // key strokes that do not need each point processed
        if (wpd.keyCodes.isAlphabet(ev.keyCode, 'r')) {
            wpd.dataPointValueOverrideEditor.show(this._dataset, this._axes, selIndexes, this);
            return;
        }

        // key strokes that need each point processed
        let lastPtCoord = {
            x: null,
            y: null
        };
        selIndexes.forEach((selIndex) => {
            const stepSize = ev.shiftKey === true ? 5 / wpd.graphicsWidget.getZoomRatio() :
                0.5 / wpd.graphicsWidget.getZoomRatio();

            let selPoint = this._dataset.getPixel(selIndex),
                pointPx = selPoint.x,
                pointPy = selPoint.y;

            // rotate to current rotation
            const currentRotation = wpd.graphicsWidget.getRotation();
            let {
                x,
                y
            } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx, pointPy);

            if (wpd.keyCodes.isUp(ev.keyCode)) {
                y = y - stepSize;
            } else if (wpd.keyCodes.isDown(ev.keyCode)) {
                y = y + stepSize;
            } else if (wpd.keyCodes.isLeft(ev.keyCode)) {
                x = x - stepSize;
            } else if (wpd.keyCodes.isRight(ev.keyCode)) {
                x = x + stepSize;
            } else if (selIndexes.length === 1) {
                // single selected point operations
                if (wpd.keyCodes.isAlphabet(ev.keyCode, 'q')) {
                    this._dataset.selectPreviousPixel();
                    selIndex = this._dataset.getSelectedPixels()[0];
                    selPoint = this._dataset.getPixel(selIndex);
                    pointPx = selPoint.x;
                    pointPy = selPoint.y;
                    ({
                        x,
                        y
                    } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx, pointPy));
                } else if (wpd.keyCodes.isAlphabet(ev.keyCode, 'w')) {
                    this._dataset.selectNextPixel();
                    selIndex = this._dataset.getSelectedPixels()[0];
                    selPoint = this._dataset.getPixel(selIndex);
                    pointPx = selPoint.x;
                    pointPy = selPoint.y;
                    ({
                        x,
                        y
                    } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx, pointPy));
                } else if (ev.altKey && wpd.keyCodes.isAlphabet(ev.keyCode, 'e')) {
                    if (this._axes.dataPointsHaveLabels) {
                        selIndex = this._dataset.getSelectedPixels()[0];
                        ev.preventDefault();
                        ev.stopPropagation();
                        wpd.dataPointLabelEditor.show(this._dataset, selIndex, this);
                        return;
                    }
                } else if (ev.altKey && !ev.repeat && (wpd.keyCodes.isDel(ev.keyCode) || wpd.keyCodes.isBackspace(ev.keyCode))) {
                    this._dataset.removePixelAtIndex(selIndex);
                    this._dataset.unselectAll();
                    if (this._dataset.findNearestPixel(pointPx, pointPy) >= 0) {
                        this._dataset.selectNearestPixel(pointPx, pointPy);
                        selIndex = this._dataset.getSelectedPixels()[0];
                        selPoint = this._dataset.getPixel(selIndex);
                        pointPx = selPoint.x;
                        pointPy = selPoint.y;
                        ({
                            x,
                            y
                        } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx, pointPy));
                    }
                    wpd.graphicsWidget.resetData();
                    wpd.graphicsWidget.forceHandlerRepaint();
                    wpd.graphicsWidget.updateZoomToImagePosn(pointPx, pointPy);
                    wpd.dataPointCounter.setCount(this._dataset.getCount());
                    ev.preventDefault();
                    ev.stopPropagation();
                    return;
                } else {
                    return;
                }
            } else {
                return;
            }

            // rotate back to original rotation
            ({
                x,
                y
            } = wpd.graphicsWidget.getRotatedCoordinates(currentRotation, 0, x, y));
            this._dataset.setPixelAt(selIndex, x, y);
            lastPtCoord = {
                x: x,
                y: y
            };
        });

        wpd.graphicsWidget.forceHandlerRepaint();
        if (lastPtCoord.x != null) {
            wpd.graphicsWidget.updateZoomToImagePosn(lastPtCoord.x, lastPtCoord.y);
        }
        ev.preventDefault();
        ev.stopPropagation();
    }

    toggleOverrideSection(pixelIndexes) {
        // Bar charts currently not supported
        const $overriddenIndicator = document.getElementById('overridden-data-indicator');

        // always start with overridden value indicator hidden
        $overriddenIndicator.hidden = true;

        if (
            // single pixel selection:
            // if selectNearestPixel does not find a pixel within the threshold
            // it returns -1
            (
                pixelIndexes.length === 1 &&
                pixelIndexes[0] >= 0
            ) ||
            pixelIndexes.length > 1
        ) {
            // display override section
            this._$overrideSection.hidden = false;

            // attach click handler for value edit popup
            this._$overrideButton.onclick = wpd.dataPointValueOverrideEditor.show.bind(
                null,
                this._dataset,
                this._axes,
                pixelIndexes,
                this
            );

            // display overridden value indicator if at least one point has
            // one override value (unless the key is label)
            this._dataset.getSelectedPixels().some(index => {
                const pixel = this._dataset.getPixel(index);
                if (pixel.metadata) {
                    let threshold = 1;
                    if (pixel.metadata.hasOwnProperty('label')) {
                        threshold += 1;
                    }
                    if (Object.keys(pixel.metadata).length >= threshold) {
                        $overriddenIndicator.hidden = false;
                        return true;
                    }
                }
                return false;
            });
        } else {
            // no point(s) selected
            this._$overrideSection.hidden = true;

            // hide button and clear onclick handler
            this._$overrideButton.onclick = null;
        }
    }

    displayMask() {
        // create a mask that makes this tool appear to still be selected
        // when the override popup is engaged
        this._$button.classList.add('pressed-button');
        wpd.toolbar.show('adjustDataPointsToolbar');
        this._$overrideSection.hidden = false;
        this._$overrideButton.classList.add('pressed-button');
    }
};

wpd.EditLabelsTool = class {
    constructor(axes, dataset) {
        this._axes = axes;
        this._dataset = dataset;
    }

    onAttach() {
        document.getElementById('edit-data-labels').classList.add('pressed-button');
        wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(this._axes, this._dataset));
    }

    onRemove() {
        document.getElementById('edit-data-labels').classList.remove('pressed-button');
        this._dataset.unselectAll();
    }

    onMouseClick(ev, pos, imagePos) {
        this._dataset.unselectAll();
        const pixelIndex = this._dataset.selectNearestPixel(imagePos.x, imagePos.y);
        if (
            pixelIndex >= 0 &&
            (
                // if point groups exist, check that point is either not in a group
                // or in the primary group
                !this._dataset.hasPointGroups() || this._dataset.getPointGroupIndexInTuple(
                    this._dataset.getTupleIndex(pixelIndex),
                    pixelIndex
                ) <= 0
            )
        ) {
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomOnEvent(ev);
            wpd.dataPointLabelEditor.show(this._dataset, pixelIndex, this);
        }
    }

    onKeyDown(ev) {
        if (ev.altKey && ev.keyCode === 69 && wpd.acquireData.isToolSwitchKey(ev.keyCode)) {
            wpd.acquireData.switchToolOnKeyPress(String.fromCharCode(ev.keyCode).toLowerCase());
        }
    }
};

wpd.dataPointCounter = {
    setCount: function(count) {
        let $counters = document.getElementsByClassName('data-point-counter');
        for (let ci = 0; ci < $counters.length; ci++) {
            $counters[ci].innerHTML = count;
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.BoxMaskTool = class {
    constructor() {
        this.isDrawing = false;
        this.topImageCorner = null;
        this.topScreenCorner = null;
        this.moveTimer = null;
        this.screenPos = null;
        this.canvasPos = null;
        this.mouseOutPos = null;
        this.mouseOutImagePos = null;
    }

    mouseMoveHandler() {
        if (this.isDrawing === false) {
            return;
        }
        let ctx = wpd.graphicsWidget.getAllContexts();
        wpd.graphicsWidget.resetHover();
        ctx.hoverCtx.strokeStyle = "rgb(0,0,0)";
        ctx.hoverCtx.strokeRect(this.topScreenCorner.x, this.topScreenCorner.y,
            this.canvasPos.x - this.topScreenCorner.x,
            this.canvasPos.y - this.topScreenCorner.y);
    }

    mouseUpHandler(ev, pos, imagePos) {
        if (this.isDrawing === false) {
            return;
        }
        clearTimeout(this.moveTimer);
        let ctx = wpd.graphicsWidget.getAllContexts();
        this.isDrawing = false;
        wpd.graphicsWidget.resetHover();
        ctx.dataCtx.globalCompositeOperation = "xor";
        ctx.oriDataCtx.globalCompositeOperation = "xor";
        ctx.dataCtx.fillStyle = "rgba(255,255,0,0.5)";
        let canvasPos = wpd.graphicsWidget.imageToCanvasPx(imagePos.x, imagePos.y);
        ctx.dataCtx.fillRect(this.topScreenCorner.x, this.topScreenCorner.y,
            canvasPos.x - this.topScreenCorner.x, canvasPos.y - this.topScreenCorner.y);
        ctx.oriDataCtx.fillStyle = "rgba(255,255,0,0.5)";
        ctx.oriDataCtx.fillRect(this.topImageCorner.x, this.topImageCorner.y,
            imagePos.x - this.topImageCorner.x,
            imagePos.y - this.topImageCorner.y);
    }

    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.MaskPainter());
        document.getElementById('box-mask').classList.add('pressed-button');
        document.getElementById('view-mask').classList.add('pressed-button');
    }

    onMouseDown(ev, pos, imagePos) {
        if (this.isDrawing === true)
            return;
        this.isDrawing = true;
        this.topImageCorner = imagePos;
        this.topScreenCorner = wpd.graphicsWidget.imageToCanvasPx(imagePos.x, imagePos.y);
    }

    onMouseMove(ev, pos, imagePos) {
        if (this.isDrawing === false)
            return;
        this.canvasPos = wpd.graphicsWidget.imageToCanvasPx(imagePos.x, imagePos.y);
        this.mouseMoveHandler();
    }

    onMouseOut(ev, pos, imagePos) {
        if (this.isDrawing === true) {
            clearTimeout(this.moveTimer);
            this.mouseOutPos = pos;
            this.mouseOutImagePos = imagePos;
        }
    }

    onDocumentMouseUp(ev, pos, imagePos) {
        if (this.mouseOutPos != null && this.mouseOutImagePos != null) {
            this.mouseUpHandler(ev, this.mouseOutPos, this.mouseOutImagePos);
        } else {
            this.mouseUpHandler(ev, pos, imagePos);
        }
        this.mouseOutPos = null;
        this.mouseOutImagePos = null;
    }

    onMouseUp(ev, pos, imagePos) {
        this.mouseUpHandler(ev, pos, imagePos);
    }

    onRemove() {
        document.getElementById('box-mask').classList.remove('pressed-button');
        document.getElementById('view-mask').classList.remove('pressed-button');
        wpd.dataMask.grabMask();
    }
};

wpd.PenMaskTool = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._isDrawing = false;
        this._moveTimer = null;
        this._screenPos = null;
        this._canvasPos = null;
        this._imagePos = null;
    }

    _mouseMoveHandler() {
        this._ctx.dataCtx.globalCompositeOperation = "xor";
        this._ctx.oriDataCtx.globalCompositeOperation = "xor";
        this._ctx.dataCtx.strokeStyle = "rgba(255,255,0,0.5)";
        this._ctx.dataCtx.lineTo(this._canvasPos.x, this._canvasPos.y);
        this._ctx.dataCtx.stroke();

        this._ctx.oriDataCtx.strokeStyle = "rgba(255,255,0,0.5)";
        this._ctx.oriDataCtx.lineTo(this._imagePos.x, this._imagePos.y);
        this._ctx.oriDataCtx.stroke();
        this._ctx.dataCtx.globalCompositeOperation = "source-over";
        this._ctx.oriDataCtx.globalCompositeOperation = "source-over";
    }

    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.MaskPainter());
        document.getElementById('pen-mask').classList.add('pressed-button');
        document.getElementById('view-mask').classList.add('pressed-button');
        document.getElementById('mask-paint-container').style.display = 'block';
    }

    onMouseDown(ev, pos, imagePos) {
        if (this._isDrawing === true)
            return;
        const lwidth = parseInt(document.getElementById('paintThickness').value, 10);
        const canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
        this._isDrawing = true;
        this._ctx.dataCtx.globalCompositeOperation = "xor";
        this._ctx.oriDataCtx.globalCompositeOperation = "xor";
        this._ctx.dataCtx.strokeStyle = "rgba(255,255,0,0.5)";
        this._ctx.dataCtx.lineWidth = lwidth * wpd.graphicsWidget.getZoomRatio();
        this._ctx.dataCtx.beginPath();
        this._ctx.dataCtx.moveTo(canvasPos.x, canvasPos.y);

        this._ctx.oriDataCtx.strokeStyle = "rgba(255,255,0,0.5)";
        this._ctx.oriDataCtx.lineWidth = lwidth;
        this._ctx.oriDataCtx.beginPath();
        this._ctx.oriDataCtx.moveTo(imagePos.x, imagePos.y);
        this._ctx.dataCtx.globalCompositeOperation = "source-over";
        this._ctx.oriDataCtx.globalCompositeOperation = "source-over";
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isDrawing === false)
            return;
        this._screenPos = pos;
        this._canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
        this._imagePos = imagePos;
        clearTimeout(this._moveTimer);
        this._moveTimer = setTimeout(() => this._mouseMoveHandler(), 2);
    }

    onMouseUp(ev, pos, imagePos) {
        clearTimeout(this._moveTimer);
        this._ctx.dataCtx.closePath();
        this._ctx.dataCtx.lineWidth = 1;
        this._ctx.oriDataCtx.closePath();
        this._ctx.oriDataCtx.lineWidth = 1;
        this._isDrawing = false;
    }

    onMouseOut(ev, pos, imagePos) {
        this.onMouseUp(ev, pos, imagePos);
    }

    onRemove() {
        document.getElementById('pen-mask').classList.remove('pressed-button');
        document.getElementById('view-mask').classList.remove('pressed-button');
        document.getElementById('mask-paint-container').style.display = 'none';
        wpd.dataMask.grabMask();
        wpd.toolbar.clear();
    }
};

wpd.EraseMaskTool = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._isDrawing = false;
        this._moveTimer = null;
        this._screenPos = null;
        this._canvasPos = null;
        this._imagePos = null;
    }

    _mouseMoveHandler() {
        this._ctx.dataCtx.globalCompositeOperation = "destination-out";
        this._ctx.oriDataCtx.globalCompositeOperation = "destination-out";

        this._ctx.dataCtx.strokeStyle = "rgba(255,255,0,1)";
        this._ctx.dataCtx.lineTo(this._canvasPos.x, this._canvasPos.y);
        this._ctx.dataCtx.stroke();

        this._ctx.oriDataCtx.strokeStyle = "rgba(255,255,0,1)";
        this._ctx.oriDataCtx.lineTo(this._imagePos.x, this._imagePos.y);
        this._ctx.oriDataCtx.stroke();
        this._ctx.dataCtx.globalCompositeOperation = "source-over";
        this._ctx.oriDataCtx.globalCompositeOperation = "source-over";
    }

    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.MaskPainter());
        document.getElementById('erase-mask').classList.add('pressed-button');
        document.getElementById('view-mask').classList.add('pressed-button');
        document.getElementById('mask-erase-container').style.display = 'block';
    }

    onMouseDown(ev, pos, imagePos) {
        if (this._isDrawing === true)
            return;
        const lwidth = parseInt(document.getElementById('eraseThickness').value, 10);
        const canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
        this._isDrawing = true;
        this._ctx.dataCtx.globalCompositeOperation = "destination-out";
        this._ctx.oriDataCtx.globalCompositeOperation = "destination-out";

        this._ctx.dataCtx.strokeStyle = "rgba(0,0,0,1)";
        this._ctx.dataCtx.lineWidth = lwidth * wpd.graphicsWidget.getZoomRatio();
        this._ctx.dataCtx.beginPath();
        this._ctx.dataCtx.moveTo(canvasPos.x, canvasPos.y);

        this._ctx.oriDataCtx.strokeStyle = "rgba(0,0,0,1)";
        this._ctx.oriDataCtx.lineWidth = lwidth;
        this._ctx.oriDataCtx.beginPath();
        this._ctx.oriDataCtx.moveTo(imagePos.x, imagePos.y);
        this._ctx.dataCtx.globalCompositeOperation = "source-over";
        this._ctx.oriDataCtx.globalCompositeOperation = "source-over";
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isDrawing === false)
            return;
        this._screenPos = pos;
        this._imagePos = imagePos;
        this._canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
        clearTimeout(this._moveTimer);
        this._moveTimer = setTimeout(() => this._mouseMoveHandler(), 2);
    }

    onMouseOut(ev, pos, imagePos) {
        this.onMouseUp(ev, pos, imagePos);
    }

    onMouseUp(ev, pos, imagePos) {
        clearTimeout(this._moveTimer);
        this._ctx.dataCtx.closePath();
        this._ctx.dataCtx.lineWidth = 1;
        this._ctx.oriDataCtx.closePath();
        this._ctx.oriDataCtx.lineWidth = 1;

        this._ctx.dataCtx.globalCompositeOperation = "source-over";
        this._ctx.oriDataCtx.globalCompositeOperation = "source-over";

        this._isDrawing = false;
    }

    onRemove() {
        document.getElementById('erase-mask').classList.remove('pressed-button');
        document.getElementById('view-mask').classList.remove('pressed-button');
        document.getElementById('mask-erase-container').style.display = 'none';
        wpd.dataMask.grabMask();
        wpd.toolbar.clear();
    }
};

wpd.ViewMaskTool = class {
    onAttach() {
        wpd.graphicsWidget.setRepainter(new wpd.MaskPainter());
        document.getElementById('view-mask').classList.add('pressed-button');
    }

    onRemove() {
        document.getElementById('view-mask').classList.remove('pressed-button');
        wpd.dataMask.grabMask();
    }
};

wpd.MaskPainter = class {
    constructor() {
        this._ctx = wpd.graphicsWidget.getAllContexts();
        const ds = wpd.tree.getActiveDataset();
        this._autoDetector = wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
        this.preventGrab = false;
        this.painterName = 'dataMaskPainter';
    }

    _painter() {
        if (this._autoDetector.mask == null || this._autoDetector.mask.size === 0) {
            return;
        }
        const imageSize = wpd.graphicsWidget.getImageSize();
        const imgData = this._ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        for (let img_index of this._autoDetector.mask) {
            imgData.data[img_index * 4] = 255;
            imgData.data[img_index * 4 + 1] = 255;
            imgData.data[img_index * 4 + 2] = 0;
            imgData.data[img_index * 4 + 3] = 255 / 2;
        }

        this._ctx.oriDataCtx.putImageData(imgData, 0, 0);
        wpd.graphicsWidget.copyImageDataLayerToScreen();
    }

    onRedraw() {
        if (!this.preventGrab) {
            wpd.dataMask.grabMask();
        }
        this._painter();
    }

    onAttach() {
        this.preventGrab = true;
        wpd.graphicsWidget.resetData();
        this.preventGrab = false;
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.AddMeasurementTool = class {
    constructor(mode) {
        this._mode = mode;
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._pointsCaptured = 0;
        this._isCapturing = true;
        this._plist = [];
        this._dpr = 1;
    }

    onAttach() {
        document.getElementById(this._mode.addButtonId).classList.add('pressed-button');
        if (this._mode.connectivity < 0) { // area/perimeter
            document.getElementById("add-polygon-info").style.display = "block";
        }
        this._dpr = window.devicePixelRatio;
    }

    onRemove() {
        document.getElementById(this._mode.addButtonId).classList.remove('pressed-button');
        if (this._mode.connectivity < 0) { // area/perimeter
            document.getElementById("add-polygon-info").style.display = "none";
        }
    }

    onKeyDown(ev) {
        // move the selected point or switch tools
        if (wpd.keyCodes.isAlphabet(ev.keyCode, 'a')) {
            wpd.graphicsWidget.resetHover();
            wpd.graphicsWidget.setTool(new wpd.AddMeasurementTool(this._mode));
            return;
        } else if (wpd.keyCodes.isAlphabet(ev.keyCode, 'd')) {
            wpd.graphicsWidget.resetHover();
            wpd.graphicsWidget.setTool(new wpd.DeleteMeasurementTool(this._mode));
            return;
        } else if ((wpd.keyCodes.isEnter(ev.keyCode) || wpd.keyCodes.isEsc(ev.keyCode)) &&
            this._isCapturing === true && this._mode.connectivity < 0) {
            this._isCapturing = false;
            this._mode.getData().addConnection(this._plist);
            wpd.graphicsWidget.resetHover();
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.setTool(new wpd.AdjustMeasurementTool(this._mode));
            return;
        }
    }

    onMouseClick(ev, pos, imagePos) {
        if (this._isCapturing) {

            wpd.graphicsWidget.resetHover();

            this._plist[this._pointsCaptured * 2] = imagePos.x;
            this._plist[this._pointsCaptured * 2 + 1] = imagePos.y;
            this._pointsCaptured = this._pointsCaptured + 1;

            // get new pos by translating imagePos
            const {
                x,
                y
            } = wpd.graphicsWidget.imageToCanvasPx(imagePos.x, imagePos.y);

            if (this._pointsCaptured === this._mode.connectivity) {
                this._isCapturing = false;
                this._mode.getData().addConnection(this._plist);
                wpd.graphicsWidget.resetHover();
                wpd.graphicsWidget.forceHandlerRepaint();
                this._mode.getData().selectNearestPoint(imagePos.x, imagePos.y);
                wpd.graphicsWidget.setTool(new wpd.AdjustMeasurementTool(this._mode));
                return;
            }

            if (this._pointsCaptured > 1) {
                // draw line from previous point to current
                const prevCanvasPx = wpd.graphicsWidget.imageToCanvasPx(
                    this._plist[(this._pointsCaptured - 2) * 2],
                    this._plist[(this._pointsCaptured - 2) * 2 + 1]);

                this._ctx.dataCtx.beginPath();
                this._ctx.dataCtx.strokeStyle = "rgb(0,0,10)";
                this._ctx.dataCtx.moveTo(prevCanvasPx.x, prevCanvasPx.y);
                this._ctx.dataCtx.lineTo(x, y);
                this._ctx.dataCtx.stroke();

                this._ctx.oriDataCtx.beginPath();
                this._ctx.oriDataCtx.strokeStyle = "rgb(0,0,10)";
                this._ctx.oriDataCtx.moveTo(this._plist[(this._pointsCaptured - 2) * 2],
                    this._plist[(this._pointsCaptured - 2) * 2 + 1]);
                this._ctx.oriDataCtx.lineTo(imagePos.x, imagePos.y);
                this._ctx.oriDataCtx.stroke();
            }

            // draw current point
            this._ctx.dataCtx.beginPath();
            this._ctx.dataCtx.fillStyle = "rgb(200, 0, 0)";
            this._ctx.dataCtx.arc(x, y, 3 * this._dpr, 0, 2.0 * Math.PI, true);
            this._ctx.dataCtx.fill();

            this._ctx.oriDataCtx.beginPath();
            this._ctx.oriDataCtx.fillStyle = "rgb(200,0,0)";
            this._ctx.oriDataCtx.arc(imagePos.x, imagePos.y, 3, 0, 2.0 * Math.PI, true);
            this._ctx.oriDataCtx.fill();
        }
        wpd.graphicsWidget.updateZoomOnEvent(ev);
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isCapturing && this._pointsCaptured >= 1) {
            wpd.graphicsWidget.resetHover();

            const px = this._plist[(this._pointsCaptured - 1) * 2];
            const py = this._plist[(this._pointsCaptured - 1) * 2 + 1];
            const prevCanvasPx = wpd.graphicsWidget.imageToCanvasPx(px, py);

            this._ctx.hoverCtx.beginPath();
            this._ctx.hoverCtx.strokeStyle = "rgb(0,0,0)";
            this._ctx.hoverCtx.lineWidth = this._dpr;
            this._ctx.hoverCtx.moveTo(prevCanvasPx.x, prevCanvasPx.y);
            const canvasPos = wpd.graphicsWidget.screenToCanvasPx(pos.x, pos.y);
            this._ctx.hoverCtx.lineTo(canvasPos.x, canvasPos.y);
            this._ctx.hoverCtx.stroke();
        }
    }
};

wpd.DeleteMeasurementTool = class {
    constructor(mode) {
        this._mode = mode;
    }

    onAttach() {
        document.getElementById(this._mode.deleteButtonId).classList.add('pressed-button');
    }

    onRemove() {
        document.getElementById(this._mode.deleteButtonId).classList.remove('pressed-button');
    }

    onKeyDown(ev) {
        // move the selected point or switch tools
        if (wpd.keyCodes.isAlphabet(ev.keyCode, 'a')) {
            wpd.graphicsWidget.setTool(new wpd.AddMeasurementTool(this._mode));
            return;
        } else if (wpd.keyCodes.isAlphabet(ev.keyCode, 'd')) {
            wpd.graphicsWidget.setTool(new wpd.DeleteMeasurementTool(this._mode));
            return;
        }
    }

    onMouseClick(ev, pos, imagePos) {
        this._mode.getData().deleteNearestConnection(imagePos.x, imagePos.y);
        wpd.graphicsWidget.setTool(new wpd.AdjustMeasurementTool(this._mode));
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomOnEvent(ev);
    }
};

wpd.AdjustMeasurementTool = class {
    constructor(mode) {
        this._mode = mode;
        this._isDragging = false;
    }

    onAttach() {}

    onMouseDown(ev, pos, imagePos) {
        this._mode.getData().selectNearestPoint(imagePos.x, imagePos.y);
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.graphicsWidget.updateZoomOnEvent(ev);
        const measurementData = this._mode.getData();
        const selectedPt = measurementData.getSelectedConnectionAndPoint();
        if (selectedPt.connectionIndex >= 0 && selectedPt.pointIndex >= 0) {
            this._isDragging = true;
        }
    }

    onMouseMove(ev, pos, imagePos) {
        if (this._isDragging) {
            const measurementData = this._mode.getData();
            const selectedPt = measurementData.getSelectedConnectionAndPoint();
            measurementData.setPointAt(selectedPt.connectionIndex, selectedPt.pointIndex, imagePos.x, imagePos.y);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomToImagePosn(imagePos.x, imagePos.y);
        }
    }

    onMouseUp(ev, pos, imagePos) {
        this._isDragging = false;
    }

    onMouseOut(ev, pos, imagePos) {
        this._isDragging = false;
    }

    onKeyDown(ev) {
        // move the selected point or switch tools
        if (wpd.keyCodes.isAlphabet(ev.keyCode, 'a')) {
            wpd.graphicsWidget.setTool(new wpd.AddMeasurementTool(this._mode));
            return;
        } else if (wpd.keyCodes.isAlphabet(ev.keyCode, 'd')) {
            wpd.graphicsWidget.setTool(new wpd.DeleteMeasurementTool(this._mode));
            return;
        }

        const measurementData = this._mode.getData();
        const selectedPt = measurementData.getSelectedConnectionAndPoint();

        if (selectedPt.connectionIndex >= 0 && selectedPt.pointIndex >= 0) {

            const stepSize = ev.shiftKey === true ? 5 / wpd.graphicsWidget.getZoomRatio() :
                0.5 / wpd.graphicsWidget.getZoomRatio();
            const pointPx = measurementData.getPointAt(selectedPt.connectionIndex,
                selectedPt.pointIndex);

            // rotate to current rotation
            const currentRotation = wpd.graphicsWidget.getRotation();
            let {
                x,
                y
            } = wpd.graphicsWidget.getRotatedCoordinates(0, currentRotation, pointPx.x, pointPx.y);

            if (wpd.keyCodes.isUp(ev.keyCode)) {
                y = y - stepSize;
            } else if (wpd.keyCodes.isDown(ev.keyCode)) {
                y = y + stepSize;
            } else if (wpd.keyCodes.isLeft(ev.keyCode)) {
                x = x - stepSize;
            } else if (wpd.keyCodes.isRight(ev.keyCode)) {
                x = x + stepSize;
            } else {
                return;
            }

            // rotate back to original rotation
            ({
                x,
                y
            } = wpd.graphicsWidget.getRotatedCoordinates(currentRotation, 0, x, y));

            measurementData.setPointAt(selectedPt.connectionIndex, selectedPt.pointIndex, x, y);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.graphicsWidget.updateZoomToImagePosn(x, y);
            ev.preventDefault();
            ev.stopPropagation();
        }
    }
};

wpd.MeasurementRepainter = class {
    constructor(mode) {
        this._mode = mode;
        this._ctx = wpd.graphicsWidget.getAllContexts();
        this._dpr = 1;
        this.painterName = 'measurementRepainter-' + mode.name;
    }

    onAttach() {
        this._dpr = window.devicePixelRatio;
    }

    onRedraw() {
        if (this._mode.name === wpd.measurementModes.distance.name) {
            this._drawDistances();
        } else if (this._mode.name === wpd.measurementModes.angle.name) {
            this._drawAngles();
        } else if (this._mode.name === wpd.measurementModes.area.name) {
            this._drawPolygons();
        }
    }

    onForcedRedraw() {
        wpd.graphicsWidget.resetData();
        this.onRedraw();
    }

    _drawLine(sx0, sy0, sx1, sy1, ix0, iy0, ix1, iy1) {
        this._ctx.dataCtx.beginPath();
        this._ctx.dataCtx.strokeStyle = "rgb(0,0,10)";
        this._ctx.dataCtx.lineWidth = this._dpr;
        this._ctx.dataCtx.moveTo(sx0, sy0);
        this._ctx.dataCtx.lineTo(sx1, sy1);
        this._ctx.dataCtx.stroke();

        this._ctx.oriDataCtx.beginPath();
        this._ctx.oriDataCtx.strokeStyle = "rgb(0,0,10)";
        this._ctx.oriDataCtx.moveTo(ix0, iy0);
        this._ctx.oriDataCtx.lineTo(ix1, iy1);
        this._ctx.oriDataCtx.stroke();
    }

    _drawPoint(sx, sy, ix, iy, isSelected) {
        this._ctx.dataCtx.beginPath();
        if (isSelected) {
            this._ctx.dataCtx.fillStyle = "rgb(0, 200, 0)";
        } else {
            this._ctx.dataCtx.fillStyle = "rgb(200, 0, 0)";
        }
        this._ctx.dataCtx.arc(sx, sy, 3 * this._dpr, 0, 2.0 * Math.PI, true);
        this._ctx.dataCtx.fill();

        this._ctx.oriDataCtx.beginPath();
        if (isSelected) {
            this._ctx.oriDataCtx.fillStyle = "rgb(0,200,0)";
        } else {
            this._ctx.oriDataCtx.fillStyle = "rgb(200,0,0)";
        }
        this._ctx.oriDataCtx.arc(ix, iy, 3, 0, 2.0 * Math.PI, true);
        this._ctx.oriDataCtx.fill();
    }

    _drawArc(sx, sy, ix, iy, theta1, theta2) {
        this._ctx.dataCtx.beginPath();
        this._ctx.dataCtx.strokeStyle = "rgb(0,0,10)";
        this._ctx.dataCtx.arc(sx, sy, 15 * this._dpr, theta1, theta2, true);
        this._ctx.dataCtx.stroke();

        this._ctx.oriDataCtx.beginPath();
        this._ctx.oriDataCtx.strokeStyle = "rgb(0,0,10)";
        this._ctx.oriDataCtx.arc(ix, iy, 15, theta1, theta2, true);
        this._ctx.oriDataCtx.stroke();
    }

    _drawLabel(sx, sy, ix, iy, lab) {
        sx = parseInt(sx, 10);
        sy = parseInt(sy, 10);
        ix = parseInt(ix, 10);
        iy = parseInt(iy, 10);

        this._ctx.dataCtx.font = (this._dpr === 1) ? "14px sans-serif" : "32px sans-serif";
        let labelWidth = this._ctx.dataCtx.measureText(lab).width;
        this._ctx.dataCtx.fillStyle = "rgba(255, 255, 255, 0.7)";
        this._ctx.dataCtx.fillRect(sx - 5 * this._dpr, sy - 15 * this._dpr,
            labelWidth + 10 * this._dpr, 25 * this._dpr);
        this._ctx.dataCtx.fillStyle = "rgb(200, 0, 0)";
        this._ctx.dataCtx.fillText(lab, sx, sy);

        this._ctx.oriDataCtx.font = "14px sans-serif";
        labelWidth = this._ctx.oriDataCtx.measureText(lab).width;
        this._ctx.oriDataCtx.fillStyle = "rgba(255, 255, 255, 0.7)";
        this._ctx.oriDataCtx.fillRect(ix - 5, iy - 15, labelWidth + 10, 25);
        this._ctx.oriDataCtx.fillStyle = "rgb(200, 0, 0)";
        this._ctx.oriDataCtx.fillText(lab, ix, iy);
    }

    _drawDistances() {
        const distData = this._mode.getData();
        const conn_count = distData.connectionCount();
        const axes = this._mode.getAxes();

        for (let conni = 0; conni < conn_count; conni++) {
            const plist = distData.getConnectionAt(conni);
            const x0 = plist[0];
            const y0 = plist[1];
            const x1 = plist[2];
            const y1 = plist[3];
            const isSelected0 = distData.isPointSelected(conni, 0);
            const isSelected1 = distData.isPointSelected(conni, 1);
            let dist;
            if (wpd.appData.isAligned() === true && axes instanceof wpd.MapAxes) {
                dist = 'Dist' + conni.toString() + ': ' +
                    axes.pixelToDataDistance(distData.getDistance(conni)).toFixed(2) +
                    ' ' + axes.getUnits();
            } else {
                dist = 'Dist' + conni.toString() + ': ' +
                    distData.getDistance(conni).toFixed(2) + ' px';
            }
            const spx0 = wpd.graphicsWidget.imageToCanvasPx(x0, y0);
            const spx1 = wpd.graphicsWidget.imageToCanvasPx(x1, y1);

            // draw connecting lines:
            this._drawLine(spx0.x, spx0.y, spx1.x, spx1.y, x0, y0, x1, y1);

            // draw data points:
            this._drawPoint(spx0.x, spx0.y, x0, y0, isSelected0);
            this._drawPoint(spx1.x, spx1.y, x1, y1, isSelected1);

            // distance label
            this._drawLabel(0.5 * (spx0.x + spx1.x), 0.5 * (spx0.y + spx1.y),
                0.5 * (x0 + x1), 0.5 * (y0 + y1), dist);
        }
    }

    _drawAngles() {
        const angleData = this._mode.getData();
        const conn_count = angleData.connectionCount();

        for (let conni = 0; conni < conn_count; conni++) {
            const plist = angleData.getConnectionAt(conni);
            const x0 = plist[0];
            const y0 = plist[1];
            const x1 = plist[2];
            const y1 = plist[3];
            const x2 = plist[4];
            const y2 = plist[5];
            const isSelected0 = angleData.isPointSelected(conni, 0);
            const isSelected1 = angleData.isPointSelected(conni, 1);
            const isSelected2 = angleData.isPointSelected(conni, 2);
            const theta = 'Theta' + conni.toString() + ': ' +
                angleData.getAngle(conni).toFixed(2) + '°';
            const theta1 = Math.atan2((y0 - y1), x0 - x1);
            const theta2 = Math.atan2((y2 - y1), x2 - x1);
            const spx0 = wpd.graphicsWidget.imageToCanvasPx(x0, y0);
            const spx1 = wpd.graphicsWidget.imageToCanvasPx(x1, y1);
            const spx2 = wpd.graphicsWidget.imageToCanvasPx(x2, y2);

            // draw connecting lines:
            this._drawLine(spx0.x, spx0.y, spx1.x, spx1.y, x0, y0, x1, y1);
            this._drawLine(spx1.x, spx1.y, spx2.x, spx2.y, x1, y1, x2, y2);

            // draw data points:
            this._drawPoint(spx0.x, spx0.y, x0, y0, isSelected0);
            this._drawPoint(spx1.x, spx1.y, x1, y1, isSelected1);
            this._drawPoint(spx2.x, spx2.y, x2, y2, isSelected2);

            // draw angle arc:
            this._drawArc(spx1.x, spx1.y, x1, y1, theta1, theta2);

            // angle label
            this._drawLabel(spx1.x + 10, spx1.y + 15, x1 + 10, y1 + 15, theta);
        }
    }

    _drawPolygons() {
        const connData = this._mode.getData();
        const connCount = connData.connectionCount();
        const axes = this._mode.getAxes();

        for (let connIdx = 0; connIdx < connCount; connIdx++) {
            const conn = connData.getConnectionAt(connIdx);
            let labelx = 0.0;
            let labely = 0.0;

            let px_prev = 0;
            let py_prev = 0;
            let spx_prev = { x: 0, y: 0 };

            for (let pi = 0; pi < conn.length; pi += 2) {
                const px = conn[pi];
                const py = conn[pi + 1];
                const spx = wpd.graphicsWidget.imageToCanvasPx(px, py);

                if (pi >= 2) {
                    this._drawLine(spx_prev.x, spx_prev.y, spx.x, spx.y,
                        px_prev, py_prev, px, py);
                }

                if (pi == conn.length - 2) {
                    const px0 = conn[0];
                    const py0 = conn[1];
                    const spx0 = wpd.graphicsWidget.imageToCanvasPx(px0, py0);
                    this._drawLine(spx0.x, spx0.y, spx.x, spx.y, px0, py0, px, py);
                }

                px_prev = px;
                py_prev = py;
                spx_prev = spx;
            }

            for (let pi = 0; pi < conn.length; pi += 2) {
                const px = conn[pi];
                const py = conn[pi + 1];
                const spx = wpd.graphicsWidget.imageToCanvasPx(px, py);
                const isSelected = connData.isPointSelected(connIdx, pi / 2);
                this._drawPoint(spx.x, spx.y, px, py, isSelected);
                labelx += px;
                labely += py;
            }
            labelx /= conn.length / 2;
            labely /= conn.length / 2;
            const labelspx = wpd.graphicsWidget.imageToCanvasPx(labelx, labely);
            let areaStr = "";
            let periStr = "";
            if (wpd.appData.isAligned() === true && axes instanceof wpd.MapAxes) {
                areaStr = "Area" + connIdx + ": " +
                    axes.pixelToDataArea(connData.getArea(connIdx)).toFixed(2) + ' ' +
                    axes.getUnits() + '^2';
                periStr =
                    "Perimeter" + connIdx + ": " +
                    axes.pixelToDataDistance(connData.getPerimeter(connIdx)).toFixed(2) +
                    ' ' + axes.getUnits();
            } else {
                areaStr = "Area" + connIdx + ": " + connData.getArea(connIdx).toFixed(2) +
                    ' px^2';
                periStr = "Perimeter" + connIdx + ": " +
                    connData.getPerimeter(connIdx).toFixed(2) + ' px';
            }
            const label = areaStr + ", " + periStr;
            this._drawLabel(labelspx.x, labelspx.y, labelx, labely, label);
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// maintain and manage current state of the application
wpd.appData = (function() {
    let _plotData = null;
    let _undoManager = null;
    let _pageManager = null;
    let _fileManager = null;

    function reset() {
        _plotData = null;
        _undoManager = null;
    }

    function getPlotData() {
        if (_plotData == null) {
            _plotData = new wpd.PlotData();
        }
        return _plotData;
    }

    function getUndoManager() {
        if (isMultipage()) {
            let currentPage = _pageManager.currentPage();
            if (_undoManager === null) {
                _undoManager = {};
            }
            if (!_undoManager.hasOwnProperty(currentPage)) {
                _undoManager[currentPage] = new wpd.UndoManager();
            }
            return _undoManager[currentPage];
        } else {
            if (_undoManager == null) {
                _undoManager = new wpd.UndoManager();
            }
            return _undoManager;
        }
    }

    function getMultipageUndoManager() {
        if (isMultipage()) {
            return _undoManager;
        }
        return null;
    }

    function setUndoManager(undoManager) {
        _undoManager = undoManager;
    }

    function getFileManager() {
        if (_fileManager == null) {
            _fileManager = new wpd.FileManager();
        }
        return _fileManager;
    }

    function getPageManager() {
        return _pageManager;
    }

    function setPageManager(pageManager) {
        _pageManager = pageManager;
        getFileManager().refreshPageInfo();
    }

    function isAligned() {
        return getPlotData().getAxesCount() > 0;
    }

    function isMultipage() {
        const pageManager = getPageManager();
        if (!pageManager) return false;
        return pageManager.pageCount() > 1;
    }

    function plotLoaded(imageData) {
        getPlotData().setTopColors(wpd.colorAnalyzer.getTopColors(imageData));
        getUndoManager().reapply();
    }

    return {
        isAligned: isAligned,
        isMultipage: isMultipage,
        getPlotData: getPlotData,
        getUndoManager: getUndoManager,
        getPageManager: getPageManager,
        getFileManager: getFileManager,
        getMultipageUndoManager: getMultipageUndoManager,
        setPageManager: setPageManager,
        setUndoManager: setUndoManager,
        reset: reset,
        plotLoaded: plotLoaded
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};
wpd.autoExtraction = (function() {
    function start() {
        wpd.colorPicker.init();
        wpd.algoManager.updateAlgoList();
    }

    return {
        start: start
    };
})();

// Manage auto extract algorithms
wpd.algoManager = (function() {
    var axes, dataset;

    function updateAlgoList() {

        dataset = wpd.tree.getActiveDataset();
        axes = wpd.appData.getPlotData().getAxesForDataset(dataset);

        let innerHTML = '';
        let $algoOptions = document.getElementById('auto-extract-algo-name');

        // Averaging Window
        if (!(axes instanceof wpd.BarAxes)) {
            innerHTML +=
                '<option value="averagingWindow">' + wpd.gettext('averaging-window') + '</option>';
        }

        // Bar Extraction
        if (axes instanceof wpd.BarAxes) {
            innerHTML +=
                '<option value="barExtraction">' + wpd.gettext('bar-extraction') + '</option>';
        }

        innerHTML += '<option value="templateMatcher">' + wpd.gettext('template-matcher') + '</option>';

        // X Step w/ Interpolation and X Step
        if (axes instanceof wpd.XYAxes) {
            innerHTML += '<option value="XStepWithInterpolation">' +
                wpd.gettext('x-step-with-interpolation') + '</option>';
            innerHTML += '<option value="XStep">' + wpd.gettext('x-step') + '</option>';
        }

        // CustomIndependents
        if (axes instanceof wpd.XYAxes) {
            innerHTML += '<option value="CustomIndependents">' + wpd.gettext('custom-independents') + '</option>';
        }

        // Blob Detector
        if (!(axes instanceof wpd.BarAxes)) {
            innerHTML +=
                '<option value="blobDetector">' + wpd.gettext('blob-detector') + '</option>';
        }


        // Histogram
        if (axes instanceof wpd.XYAxes) {
            innerHTML += '<option value="histogram">' + wpd.gettext('histogram') + '</option>';
        }

        $algoOptions.innerHTML = innerHTML;

        let autoDetector = getAutoDetectionData();
        if (autoDetector.algorithm != null) {
            if (autoDetector.algorithm instanceof wpd.AveragingWindowAlgo) {
                $algoOptions.value = "averagingWindow";
            } else if (autoDetector.algorithm instanceof wpd.XStepWithInterpolationAlgo) {
                $algoOptions.value = "XStepWithInterpolation";
            } else if (autoDetector.algorithm instanceof wpd.CustomIndependents) {
                $algoOptions.value = "CustomIndependents";
            } else if (autoDetector.algorithm instanceof wpd.AveragingWindowWithStepSizeAlgo) {
                $algoOptions.value = "XStep";
            } else if (autoDetector.algorithm instanceof wpd.BlobDetectorAlgo) {
                $algoOptions.value = "blobDetector";
            } else if (autoDetector.algorithm instanceof wpd.BarExtractionAlgo) {
                if (axes instanceof wpd.XYAxes) {
                    $algoOptions.value = "histogram";
                } else {
                    $algoOptions.value = "barExtraction";
                }
            } else if (autoDetector.algorithm instanceof wpd.TemplateMatcherAlgo) {
                $algoOptions.value = "templateMatcher";
            }
            renderParameters(autoDetector.algorithm);
        } else {
            applyAlgoSelection();
        }
    }

    function getAutoDetectionData() {
        let ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function applyAlgoSelection() {
        let $algoOptions = document.getElementById('auto-extract-algo-name');
        let selectedValue = $algoOptions.value;
        let autoDetector = getAutoDetectionData();

        if (selectedValue === 'averagingWindow') {
            autoDetector.algorithm = new wpd.AveragingWindowAlgo();
        } else if (selectedValue === 'XStepWithInterpolation') {
            autoDetector.algorithm = new wpd.XStepWithInterpolationAlgo();
        } else if (selectedValue === 'CustomIndependents') {
            autoDetector.algorithm = new wpd.CustomIndependents();
        } else if (selectedValue === 'XStep') {
            autoDetector.algorithm = new wpd.AveragingWindowWithStepSizeAlgo();
        } else if (selectedValue === 'blobDetector') {
            autoDetector.algorithm = new wpd.BlobDetectorAlgo();
        } else if (selectedValue === 'barExtraction' || selectedValue === 'histogram') {
            autoDetector.algorithm = new wpd.BarExtractionAlgo();
        } else if (selectedValue == 'templateMatcher') {
            autoDetector.algorithm = new wpd.TemplateMatcherAlgo();
        } else {
            autoDetector.algorithm = new wpd.AveragingWindowAlgo();
        }

        renderParameters(autoDetector.algorithm);
    }

    function renderParameters(algo) {
        let $paramContainer = document.getElementById('algo-parameter-container');
        let algoParams = algo.getParamList(axes);
        let algoParamKeys = Object.keys(algoParams);
        let tableString = "<table>";

        for (let pi = 0; pi < algoParamKeys.length; pi++) {
            let algoParam = algoParams[algoParamKeys[pi]];
            tableString += '<tr><td>' + algoParam[0] +
                '</td><td><input type="text" size=3 id="algo-param-' + algoParamKeys[pi] +
                '" class="algo-params" value="' + algoParam[2] + '"/></td><td>' +
                algoParam[1] + '</td></tr>';
        }

        tableString += "</table>";
        $paramContainer.innerHTML = tableString;
        let autoDetector = getAutoDetectionData();
        renderSpecialControls(autoDetector.algorithm);
    }

    function renderSpecialControls(algo) {
        // hide all custom controls first
        const $algoControls = document.querySelectorAll('.algo-controls');
        for (let $ctrl of $algoControls) {
            $ctrl.style.display = 'none';
        }

        // now enable the ones we need
        if (algo instanceof wpd.TemplateMatcherAlgo) {
            const $ctrls = document.getElementById('template-matcher-controls');
            $ctrls.style.display = "inline-block";
        } else if (algo instanceof wpd.CustomIndependents) {
            const $ctrls = document.getElementById('custom-indeps-controls');
            $ctrls.style.display = "inline-block";
        }
    }

    function selectTemplate(mode) {
        const autoDetector = getAutoDetectionData();
        const algo = autoDetector.algorithm;
        if (algo instanceof wpd.TemplateMatcherAlgo) {
            const ctx = wpd.graphicsWidget.getAllContexts();
            const imageSize = wpd.graphicsWidget.getImageSize();
            const imageData = ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);
            autoDetector.imageWidth = imageSize.width;
            autoDetector.imageHeight = imageSize.height;
            autoDetector.generateBinaryData(imageData);
            if (mode === "point") {
                wpd.graphicsWidget.setTool(new wpd.TemplateMatcherPointTool(algo, autoDetector));
            } else {
                wpd.graphicsWidget.setTool(new wpd.TemplateMatcherBoxTool(algo, autoDetector));
            }
        }
    }

    function run() {
        wpd.busyNote.show();
        document.getElementById('algo-run-btn').disabled = true;
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        let repainter = new wpd.DataPointsRepainter(axes, dataset);
        let $paramFields = document.getElementsByClassName('algo-params');
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();

        let algoParams = {};
        for (let pi = 0; pi < $paramFields.length; pi++) {
            let paramId = $paramFields[pi].id;
            let paramVar = paramId.replace('algo-param-', '');
            algoParams[paramVar] = $paramFields[pi].value;
        }
        algo.setParams(algoParams);

        wpd.graphicsWidget.removeTool();

        let imageData = ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        autoDetector.imageWidth = imageSize.width;
        autoDetector.imageHeight = imageSize.height;
        autoDetector.generateBinaryData(imageData);
        wpd.graphicsWidget.setRepainter(repainter);

        const isTemplateMatching = algo instanceof wpd.TemplateMatcherAlgo;
        if (isTemplateMatching) {
            algo.setOnCompleteCallback(() => {
                wpd.graphicsWidget.forceHandlerRepaint();
                wpd.dataPointCounter.setCount(dataset.getCount());
                document.getElementById('algo-run-btn').disabled = false;
                wpd.busyNote.close();
            });
            algo.run(autoDetector, dataset, axes, imageData);
        } else {
            algo.run(autoDetector, dataset, axes, imageData);
            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.dataPointCounter.setCount(dataset.getCount());
            document.getElementById('algo-run-btn').disabled = false;
            wpd.busyNote.close();
        }
        return true;
    }

    function getCustomXValues() {
        wpd.popup.show('custom-indeps-dialog');
        const $x = document.getElementById('custom-indeps-x-input');
        // todo populate this with the algo values
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        if (!algo instanceof wpd.CustomIndependents) {
            console.error("incorrect algo type!");
            return
        }
        $x.value = algo.getXVals();
    }

    function setCustomXValues() {
        const $x = document.getElementById('custom-indeps-x-input');
        let autoDetector = getAutoDetectionData();
        let algo = autoDetector.algorithm;
        if (!algo instanceof wpd.CustomIndependents) {
            console.error("incorrect algo type!");
            return
        }
        algo.setXVals($x.value);
        wpd.popup.close('custom-indeps-dialog');
        // save it to the algo values
    }

    return {
        updateAlgoList: updateAlgoList,
        applyAlgoSelection: applyAlgoSelection,
        run: run,
        selectTemplate: selectTemplate,
        getCustomXValues: getCustomXValues,
        setCustomXValues: setCustomXValues,
    };
})();

wpd.dataMask = (function() {
    function getAutoDetectionData() {
        let ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function grabMask() {
        // Mask is just a list of pixels with the yellow color in the data layer
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();
        let maskDataPx = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        let maskData = new Set();
        let autoDetector = getAutoDetectionData();

        for (let i = 0; i < maskDataPx.data.length; i += 4) {
            if (maskDataPx.data[i] === 255 && maskDataPx.data[i + 1] === 255 &&
                maskDataPx.data[i + 2] === 0) {
                maskData.add(i / 4);
            }
        }

        autoDetector.setMask(maskData);
    }

    function markBox() {
        let tool = new wpd.BoxMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function markPen() {
        let tool = new wpd.PenMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function eraseMarks() {
        let tool = new wpd.EraseMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function viewMask() {
        let tool = new wpd.ViewMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function clearMask() {
        wpd.graphicsWidget.resetData();
        grabMask();
    }

    // "Erase All" sits next to the other mask buttons, so ask first (#289)
    function confirmClearMask() {
        wpd.okCancelPopup.show(wpd.gettext('erase-mask-confirm-title'),
            wpd.gettext('erase-mask-confirm-text'), clearMask);
    }

    // set a pen/eraser width slider from its number box (#153)
    function setStrokeWidth(sliderId, value) {
        const width = parseInt(value, 10);
        if (width >= 1) {
            document.getElementById(sliderId).value = Math.min(width, 150);
        }
    }

    return {
        grabMask: grabMask,
        markBox: markBox,
        markPen: markPen,
        eraseMarks: eraseMarks,
        viewMask: viewMask,
        clearMask: clearMask,
        confirmClearMask: confirmClearMask,
        setStrokeWidth: setStrokeWidth
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.AxesCalibrator = class {
    constructor(calibration, isEditing) {
        this._calibration = calibration;
        this._isEditing = isEditing;
    }
};

wpd.XYAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() { return "xy"; }
    static get axesClass() { return wpd.XYAxes; }
    static get calibrationSpec() {
        return { dimensions: 2, labels: ['X1', 'X2', 'Y1', 'Y2'], labelPositions: ['N', 'N', 'E', 'E'], maxPointCount: 4 };
    }
    get calibrateButtonId() { return "xy-axes-calibrate"; }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("xy-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 4) {
                document.getElementById('xy-axes-x1').value = prevCal.getPoint(0).dx;
                document.getElementById('xy-axes-x2').value = prevCal.getPoint(1).dx;
                document.getElementById('xy-axes-y1').value = prevCal.getPoint(2).dy;
                document.getElementById('xy-axes-y2').value = prevCal.getPoint(3).dy;
                const $xscale = document.getElementById('xy-axes-xscale');
                if (axes.isLogX()) {
                    $xscale.value = "log";
                } else if (axes.isDate(0)) {
                    $xscale.value = "date";
                } else {
                    $xscale.value = "linear";
                }
                const $yscale = document.getElementById('xy-axes-yscale');
                if (axes.isLogY()) {
                    $yscale.value = "log";
                } else if (axes.isDate(1)) {
                    $yscale.value = "date";
                } else {
                    $yscale.value = "linear";
                }
                document.getElementById('xy-axes-skip-rotation').checked = axes.noRotation();
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("xy-axes-calibrate").disabled = true;
        }
    }

    align() {
        let xmin = document.getElementById('xy-axes-x1').value;
        let xmax = document.getElementById('xy-axes-x2').value;
        let ymin = document.getElementById('xy-axes-y1').value;
        let ymax = document.getElementById('xy-axes-y2').value;
        const $xscale = document.getElementById('xy-axes-xscale');
        const $yscale = document.getElementById('xy-axes-yscale');
        let xlog = ($xscale.value === "log");
        let ylog = ($yscale.value === "log");
        let noRotation = document.getElementById('xy-axes-skip-rotation').checked;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.XYAxes();

        // validate log scale values
        if ((xlog && (parseFloat(xmin) == 0 || parseFloat(xmax) == 0)) ||
            (ylog && (parseFloat(ymin) == 0 || parseFloat(ymax) == 0))) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-log-inputs'),
                wpd.gettext('calibration-enter-valid-log'),
                wpd.alignAxes.getCornerValues);
            return false;
        }

        this._calibration.setDataAt(0, xmin, ymin);
        this._calibration.setDataAt(1, xmax, ymin);
        this._calibration.setDataAt(2, xmin, ymin);
        this._calibration.setDataAt(3, xmax, ymax);
        if (!axes.calibrate(this._calibration, xlog, ylog, noRotation)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }

        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.XYAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.BarAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() { return "bar"; }
    static get axesClass() { return wpd.BarAxes; }
    static get calibrationSpec() {
        return { dimensions: 2, labels: ['P1', 'P2'], labelPositions: ['S', 'S'], maxPointCount: 2 };
    }
    get calibrateButtonId() { return "bar-axes-calibrate"; }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("bar-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 2) {
                document.getElementById('bar-axes-p1').value = prevCal.getPoint(0).dy;
                document.getElementById('bar-axes-p2').value = prevCal.getPoint(1).dy;
                const $scale = document.getElementById("bar-axes-scale");
                $scale.value = axes.isLog() ? "log" : "linear";
                document.getElementById('bar-axes-rotated').checked = axes.isRotated();
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("bar-axes-calibrate").disabled = true;
        }
    }

    align() {
        let p1 = document.getElementById('bar-axes-p1').value;
        let p2 = document.getElementById('bar-axes-p2').value;
        const $scale = document.getElementById("bar-axes-scale");
        let isLogScale = ($scale.value == "log");
        let isRotated = document.getElementById('bar-axes-rotated').checked;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.BarAxes();

        this._calibration.setDataAt(0, 0, p1);
        this._calibration.setDataAt(1, 0, p2);
        if (!axes.calibrate(this._calibration, isLogScale, isRotated)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.BarAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.PolarAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() { return "polar"; }
    static get axesClass() { return wpd.PolarAxes; }
    static get calibrationSpec() {
        return { dimensions: 2, labels: ['Origin', 'P1', 'P2'], labelPositions: ['E', 'S', 'S'], maxPointCount: 3 };
    }
    get calibrateButtonId() { return "polar-axes-calibrate"; }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("polar-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 3) {
                document.getElementById('polar-axes-r1').value = prevCal.getPoint(1).dx;
                document.getElementById('polar-axes-theta1').value = prevCal.getPoint(1).dy;
                document.getElementById('polar-axes-r2').value = prevCal.getPoint(2).dx;
                document.getElementById('polar-axes-theta2').value = prevCal.getPoint(2).dy;
                const $orientation = document.getElementById('polar-axes-angular-orientation');
                const $units = document.getElementById('polar-axes-angular-units');
                const $scale = document.getElementById('polar-axes-scale');
                $units.value = axes.isThetaDegrees() ? "degrees" : "radians";
                $orientation.value = axes.isThetaClockwise() ? "clockwise" : "anticlockwise";
                $scale.value = axes.isRadialLog() ? "log" : "linear";
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("polar-axes-calibrate").disabled = true;
        }
    }

    align() {
        let r1 = parseFloat(document.getElementById('polar-axes-r1').value);
        let theta1 = parseFloat(document.getElementById('polar-axes-theta1').value);
        let r2 = parseFloat(document.getElementById('polar-axes-r2').value);
        let theta2 = parseFloat(document.getElementById('polar-axes-theta2').value);
        let angUnits = document.getElementById('polar-axes-angular-units').value;
        let orientation = document.getElementById('polar-axes-angular-orientation').value;
        let isClockwise = (orientation === "clockwise");
        let rscale = document.getElementById('polar-axes-scale').value;
        let isRLog = (rscale === "log");
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.PolarAxes();
        let isDegrees = (angUnits === "degrees");

        this._calibration.setDataAt(1, r1, theta1);
        this._calibration.setDataAt(2, r2, theta2);
        if (!axes.calibrate(this._calibration, isDegrees, isClockwise, isRLog)) {
            wpd.messagePopup.show(wpd.gettext('calibration-invalid-inputs'),
                wpd.gettext('calibration-enter-valid'),
                wpd.alignAxes.getCornerValues);
            return false;
        }
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.PolarAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.TernaryAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() { return "ternary"; }
    static get axesClass() { return wpd.TernaryAxes; }
    static get calibrationSpec() {
        return { dimensions: 2, labels: ['A', 'B', 'C'], labelPositions: ['S', 'S', 'E'], maxPointCount: 3 };
    }
    get calibrateButtonId() { return "ternary-axes-calibrate"; }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show('ternary-axes-sidebar');
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 3) {
                const $range = document.getElementById('ternary-axes-scale');
                $range.value = axes.isRange100() ? "scale100" : "scale1";
                const $orient = document.getElementById('ternary-axes-normal');
                $orient.checked = axes.isNormalOrientation();
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("ternary-axes-calibrate").disabled = true;
        }
    }

    align() {
        const $range = document.getElementById('ternary-axes-scale');
        const $orient = document.getElementById('ternary-axes-normal');
        let range100 = ($range.value == "scale100");
        let ternaryNormal = $orient.checked;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.TernaryAxes();

        axes.calibrate(this._calibration, range100, ternaryNormal);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.TernaryAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }

        return true;
    }
};

wpd.MapAxesCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() { return "map"; }
    static get axesClass() { return wpd.MapAxes; }
    static get calibrationSpec() {
        return { dimensions: 2, labels: ['P1', 'P2'], labelPositions: ['S', 'S'], maxPointCount: 2 };
    }
    get calibrateButtonId() { return "map-axes-calibrate"; }

    pickCorners() {
        var tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show("map-axes-sidebar");
        if (this._isEditing) {
            let axes = wpd.tree.getActiveAxes();
            let prevCal = axes.calibration;
            if (prevCal.getCount() == 2) {
                document.getElementById('map-axes-scale').value = axes.getScaleLength();
                document.getElementById('map-axes-units').value = axes.getUnits();
                const $origin = document.getElementById('map-axes-origin');
                $origin.value = axes.getOriginLocation() == "bottom-left" ? "bottom-left" : "top-left";
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("map-axes-calibrate").disabled = true;
        }
    }

    align() {
        let scaleLength = parseFloat(document.getElementById('map-axes-scale').value);
        let scaleUnits = document.getElementById('map-axes-units').value;
        let originLocation = document.getElementById('map-axes-origin').value;
        let imageHeight = wpd.graphicsWidget.getImageSize().height;
        let axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.MapAxes();

        axes.calibrate(this._calibration, scaleLength, scaleUnits, originLocation, imageHeight);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.MapAxes);
            let plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};

wpd.CircularChartRecorderCalibrator = class extends wpd.AxesCalibrator {
    static get typeString() { return "circular-chart-recorder"; }
    static get axesClass() { return wpd.CircularChartRecorderAxes; }
    static get calibrationSpec() {
        return { dimensions: 2, labels: ['(T0,R0)', '(T0,R1)', '(T0,R2)', '(T1,R2)', '(T2,R2)'], labelPositions: ['S', 'S', 'S', 'S', 'S'], maxPointCount: 5 };
    }
    get calibrateButtonId() { return "ccr-axes-calibrate"; }

    pickCorners() {
        let tool = new wpd.AxesCornersTool(this._calibration, this._isEditing);
        wpd.graphicsWidget.setTool(tool);
        wpd.sidebar.show('ccr-axes-sidebar');
        if (this._isEditing) {
            const axes = wpd.tree.getActiveAxes();
            const prevCal = axes.calibration;
            if (prevCal.getCount() == 5) {
                document.getElementById('ccr-t0').value = prevCal.getPoint(0).dx;
                document.getElementById('ccr-r0').value = prevCal.getPoint(0).dy;
                const startTime = axes.getStartTime();
                const rotationTime = axes.getRotationTime();
                const rotationDirection = axes.getRotationDirection();
                if (startTime != null) {
                    document.getElementById('ccr-tstart').value = startTime;
                    document.getElementById('ccr-rotation-time').value = rotationTime;
                    document.getElementById('ccr-direction').value = rotationDirection;
                }
                document.getElementById('ccr-r2').value = prevCal.getPoint(2).dy;
            }
        }
        if (this._calibration.getCount() < this._calibration.maxPointCount) {
            document.getElementById("ccr-axes-calibrate").disabled = true;
        }
    }

    align() {
        const t0 = document.getElementById('ccr-t0').value;
        const r0 = parseFloat(document.getElementById('ccr-r0').value);
        const r2 = parseFloat(document.getElementById('ccr-r2').value);
        const tstart = document.getElementById('ccr-tstart').value;
        const rotationTime = document.getElementById('ccr-rotation-time').value;
        const rotationDirection = document.getElementById('ccr-direction').value;
        const axes = this._isEditing ? wpd.tree.getActiveAxes() : new wpd.CircularChartRecorderAxes();

        this._calibration.setDataAt(0, t0, r0);
        this._calibration.setDataAt(1, t0, 0);
        this._calibration.setDataAt(2, t0, r2);
        this._calibration.setDataAt(3, 0, r2);
        this._calibration.setDataAt(4, 0, r2);

        axes.calibrate(this._calibration, tstart, rotationTime, rotationDirection);
        if (!this._isEditing) {
            axes.name = wpd.alignAxes.chooseAxesName(wpd.CircularChartRecorderAxes);
            const plot = wpd.appData.getPlotData();
            plot.addAxes(axes, wpd.appData.isMultipage());
            wpd.alignAxes.postProcessAxesAdd(axes);
        }
        return true;
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.alignAxes = (function() {
    let calibration = null;
    let calibrator = null;

    const ALL_CALIBRATORS = [
        wpd.XYAxesCalibrator, wpd.BarAxesCalibrator, wpd.PolarAxesCalibrator,
        wpd.TernaryAxesCalibrator, wpd.MapAxesCalibrator, wpd.CircularChartRecorderCalibrator
    ];
    const BY_TYPE = Object.fromEntries(ALL_CALIBRATORS.map(C => [C.typeString, C]));
    const BY_AXES_CLASS = ALL_CALIBRATORS.map(C => [C.axesClass, C]);

    function initiatePlotAlignment(axesTypeString) {
        if (axesTypeString === "image") {
            calibration = null;
            calibrator = null;
            const imageAxes = new wpd.ImageAxes();
            imageAxes.name = wpd.alignAxes.makeAxesName(wpd.ImageAxes);
            imageAxes.calibrate();
            wpd.appData.getPlotData().addAxes(imageAxes, wpd.appData.isMultipage());
            postProcessAxesAdd(imageAxes);
            wpd.tree.refresh();
            const dsNameColl = getCurrentDatasetNames();
            if (dsNameColl.length > 0) {
                const dsName = dsNameColl[dsNameColl.length - 1];
                wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + dsName, true);
            }
            wpd.acquireData.load();
            return;
        }

        const CalibratorClass = BY_TYPE[axesTypeString];
        if (!CalibratorClass) {
            console.error("unknown axes type string", axesTypeString);
            return;
        }
        const spec = CalibratorClass.calibrationSpec;
        calibration = new wpd.Calibration(spec.dimensions);
        calibration.labels = spec.labels;
        calibration.labelPositions = spec.labelPositions;
        calibration.maxPointCount = spec.maxPointCount;
        calibrator = new CalibratorClass(calibration);

        wpd.tree.selectPath("/" + wpd.gettext("axes"));
        calibrator.pickCorners();
        fillAxesNameInput();
        if (axesTypeString === "circular-chart-recorder") {
            wpd.graphicsWidget.setRepainter(new wpd.CircularChartRecorderAlignmentRepainter(calibration));
        } else {
            wpd.graphicsWidget.setRepainter(new wpd.AlignmentCornersRepainter(calibration, axesTypeString));
        }
    }

    // Names of the datasets shown in the tree: those of the current file and,
    // for a PDF, the current page (other pages can have e.g. "Default Dataset").
    function getCurrentDatasetNames() {
        let datasets = wpd.appData.getFileManager().filterToCurrentFileDatasets(
            wpd.appData.getPlotData().getDatasets());
        if (wpd.appData.isMultipage()) {
            datasets = wpd.appData.getPageManager().filterToCurrentPageDatasets(datasets);
        }
        return datasets.map(ds => ds.name);
    }

    function calibrationCompleted() {
        if (calibrator?.calibrateButtonId) {
            document.getElementById(calibrator.calibrateButtonId).disabled = false;
        } else {
            wpd.sidebar.show('axes-calibration-sidebar');
        }
    }

    function zoomCalPoint(i) {
        var point = calibration.getPoint(i);
        wpd.graphicsWidget.updateZoomToImagePosn(point.px, point.py);
    }

    // Called after the "invalid calibration inputs" message is dismissed.
    // The calibrators show their value sidebar from pickCorners() and no
    // longer have a getCornerValues() step, so calling it used to throw.
    function getCornerValues() {
        if (typeof calibrator?.getCornerValues === "function") {
            calibrator.getCornerValues();
        }
        fillAxesNameInput();
    }

    // the "Name" box in the calibration sidebar, e.g. #xy-axes-name
    function getAxesNameInput() {
        if (!calibrator?.calibrateButtonId) {
            return null;
        }
        return document.getElementById(calibrator.calibrateButtonId.replace('-calibrate', '-name'));
    }

    // Pre-fill the name box once per calibration (getCornerValues also runs
    // again after an invalid-input message, which shouldn't undo a typed name)
    function fillAxesNameInput() {
        const $name = getAxesNameInput();
        if ($name == null || calibrator._nameFilled) {
            return;
        }
        $name.value = calibrator._isEditing ? wpd.tree.getActiveAxes().name :
            makeAxesName(calibrator.constructor.axesClass);
        calibrator._nameFilled = true;
    }

    // Name for a new axes: the one typed in the calibration sidebar, unless
    // it's blank or already taken, in which case a default name is generated.
    function chooseAxesName(axType) {
        const $name = getAxesNameInput();
        const name = $name != null ? $name.value.trim() : '';
        if (name !== '' && wpd.appData.getPlotData().getAxesNames().indexOf(name) < 0) {
            return name;
        }
        return makeAxesName(axType);
    }

    // When re-calibrating existing axes, apply a changed name if it's free.
    function applyEditedAxesName() {
        const $name = getAxesNameInput();
        const axes = wpd.tree.getActiveAxes();
        if ($name == null || axes == null) {
            return;
        }
        const name = $name.value.trim();
        if (name !== '' && name !== axes.name &&
            wpd.appData.getPlotData().getAxesNames().indexOf(name) < 0) {
            axes.name = name;
        }
    }

    function pickCorners() {
        calibrator.pickCorners();
    }

    function align() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        if (!calibrator.align()) {
            return;
        }
        if (calibrator._isEditing) {
            applyEditedAxesName();
        }
        wpd.sidebar.clear();
        wpd.tree.refresh();
        let dsNameColl = getCurrentDatasetNames();
        if (dsNameColl.length > 0) {
            let dsName = dsNameColl[0];
            wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + dsName);
        }
    }

    function editAlignment() {
        let hasAlignment = wpd.appData.isAligned() && calibrator != null;
        if (hasAlignment) {
            wpd.popup.show('edit-or-reset-calibration-popup');
        } else {
            wpd.calibrateAxesDialog.open();
        }
    }

    function addCalibration() {
        wpd.calibrateAxesDialog.open();
    }

    function reloadCalibrationForEditing() {
        wpd.popup.close('edit-or-reset-calibration-popup');
        calibrator = null;
        const axes = wpd.tree.getActiveAxes();
        calibration = axes.calibration;
        const entry = BY_AXES_CLASS.find(([AxesClass]) => axes instanceof AxesClass);
        if (!entry) return;
        const [, CalibratorClass] = entry;
        const axesTypeString = CalibratorClass.typeString;
        calibrator = new CalibratorClass(calibration, true);
        calibrator.pickCorners();
        fillAxesNameInput();
        if (axesTypeString === "circular-chart-recorder") {
            wpd.graphicsWidget.setRepainter(new wpd.CircularChartRecorderAlignmentRepainter(calibration));
        } else {
            wpd.graphicsWidget.setRepainter(new wpd.AlignmentCornersRepainter(calibration, axesTypeString));
        }
        wpd.graphicsWidget.forceHandlerRepaint();
        if (calibrator.calibrateButtonId) {
            document.getElementById(calibrator.calibrateButtonId).disabled = false;
        } else {
            wpd.sidebar.show('axes-calibration-sidebar');
        }
    }

    function deleteCalibration() {
        wpd.okCancelPopup.show(wpd.gettext("delete-axes"), wpd.gettext("delete-axes-text"), deleteAssociatedDatasets);
    }

    function deleteAssociatedDatasets() {
        const deleteAxes = () => {
            const plotData = wpd.appData.getPlotData();
            const axes = wpd.tree.getActiveAxes();
            plotData.deleteAxes(axes);
            if (wpd.appData.isMultipage()) {
                wpd.appData.getPageManager().deleteAxesFromCurrentPage([axes]);
            }
            wpd.tree.refresh();
            wpd.tree.selectPath("/" + wpd.gettext("axes"));
            // dispatch axes delete event
            wpd.events.dispatch("wpd.axes.delete", {
                axes: axes
            });
        };

        const plotData = wpd.appData.getPlotData();
        const axes = wpd.tree.getActiveAxes();

        // get all datasets and filter to datasets of active axes
        const datasets = plotData.getDatasets();
        const axesDatasets = datasets.filter((ds) => plotData.getAxesForDataset(ds) === axes);

        if (axesDatasets.length > 0) {
            // only display delete associated datasets popup if they exist
            wpd.okCancelPopup.show(
                wpd.gettext("delete-associated-datasets"),
                wpd.gettext("delete-associated-datasets-text"),
                () => {
                    for (const dataset of axesDatasets) {
                        plotData.deleteDataset(dataset);
                        wpd.appData.getFileManager().deleteDatasetsFromCurrentFile([dataset]);
                        if (wpd.appData.isMultipage()) {
                            wpd.appData.getPageManager().deleteDatasetsFromCurrentPage([dataset]);
                        }
                        // dispatch dataset delete event
                        wpd.events.dispatch("wpd.dataset.delete", {
                            dataset: dataset
                        });

                        // no need to refresh the tree here
                    }

                    deleteAxes();
                },
                deleteAxes,
            );
        } else {
            // otherwise, proceed to delete the axes
            deleteAxes();
        }
    }

    function showRenameAxes() {
        const axes = wpd.tree.getActiveAxes();
        const $axName = document.getElementById("rename-axes-name-input");
        $axName.value = axes.name;
        wpd.popup.show('rename-axes-popup');
    }

    function renameAxes() {
        const $axName = document.getElementById("rename-axes-name-input");
        wpd.popup.close('rename-axes-popup');
        // check if this name already exists
        const name = $axName.value.trim();
        const plotData = wpd.appData.getPlotData();
        if (plotData.getAxesNames().indexOf(name) >= 0 || name.length === 0) {
            wpd.messagePopup.show(wpd.gettext("rename-axes-error"),
                wpd.gettext("axes-exists-error"), showRenameAxes);
            return;
        }
        const axes = wpd.tree.getActiveAxes();
        axes.name = name;
        wpd.tree.refresh();
        wpd.tree.selectPath("/" + wpd.gettext("axes") + "/" + name, true);
    }

    function renameKeypress(e) {
        if (e.key === "Enter") {
            renameAxes();
        }
    }

    const AXES_NAME_KEYS = new Map([
        [wpd.XYAxes, "axes-name-xy"],
        [wpd.BarAxes, "axes-name-bar"],
        [wpd.PolarAxes, "axes-name-polar"],
        [wpd.TernaryAxes, "axes-name-ternary"],
        [wpd.MapAxes, "axes-name-map"],
        [wpd.ImageAxes, "axes-name-image"],
        [wpd.CircularChartRecorderAxes, "axes-name-circular-chart-recorder"],
    ]);

    function makeAxesName(axType) {
        const plotData = wpd.appData.getPlotData();
        const name = wpd.gettext(AXES_NAME_KEYS.get(axType) ?? "");
        const existingAxesNames = plotData.getAxesNames();
        let idx = 2;
        let fullName = name;
        while (existingAxesNames.indexOf(fullName) >= 0) {
            fullName = name + " " + idx;
            idx++;
        }
        return fullName;
    }

    function postProcessAxesAdd(axes, suppressDatasetCreation) {
        // dispatch axes add event
        wpd.events.dispatch("wpd.axes.add", {
            axes: axes
        });

        const plotData = wpd.appData.getPlotData();
        const fileManager = wpd.appData.getFileManager();
        const pageManager = wpd.appData.getPageManager();

        fileManager.addAxesToCurrentFile([axes]);

        let axesColl = fileManager.filterToCurrentFileAxes(plotData.getAxesColl());
        let datasetColl = fileManager.filterToCurrentFileDatasets(plotData.getDatasets());

        if (wpd.appData.isMultipage()) {
            pageManager.addAxesToCurrentPage([axes]);
            axesColl = pageManager.filterToCurrentPageAxes(axesColl);
            datasetColl = pageManager.filterToCurrentPageDatasets(datasetColl);
        }

        // create a default dataset and associate it with the axes if this is the first
        // axes (in the file and/or page) and datasets do not yet exist
        if (axesColl.length === 1 && datasetColl.length === 0 && suppressDatasetCreation != true) {
            let dataset = new wpd.Dataset();
            dataset.name = 'Default Dataset';
            const count = wpd.dataSeriesManagement.getDatasetWithNameCount(dataset.name);
            if (count > 0) dataset.name += ' ' + (count + 1);

            plotData.addDataset(dataset);
            plotData.setAxesForDataset(dataset, axes);
            fileManager.addDatasetsToCurrentFile([dataset]);

            if (wpd.appData.isMultipage()) {
                pageManager.addDatasetsToCurrentPage([dataset]);
            }

            // dispatch dataset add event
            wpd.events.dispatch("wpd.dataset.add", {
                dataset: dataset
            });
        }
    }

    return {
        start: initiatePlotAlignment,
        calibrationCompleted: calibrationCompleted,
        zoomCalPoint: zoomCalPoint,
        getCornerValues: getCornerValues,
        pickCorners: pickCorners,
        align: align,
        editAlignment: editAlignment,
        reloadCalibrationForEditing: reloadCalibrationForEditing,
        addCalibration: addCalibration,
        deleteCalibration: deleteCalibration,
        showRenameAxes: showRenameAxes,
        makeAxesName: makeAxesName,
        chooseAxesName: chooseAxesName,
        renameAxes: renameAxes,
        renameKeypress: renameKeypress,
        postProcessAxesAdd: postProcessAxesAdd
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// browserInfo.js - browser and available HTML5 feature detection
var wpd = wpd || {};
wpd.browserInfo = (function() {
    function checkBrowser() {
        if (!window.FileReader || typeof WebAssembly !== "object" || !("download" in document.createElement("a"))) {
            alert(
                'WARNING!\nYour web browser may not be fully supported. Please use a recent version of Google Chrome, Firefox or Safari browser with HTML5 and WebAssembly support.');
        }
    }

    function isElectronBrowser() {
        if (navigator.userAgent.includes("Electron")) {
            return true;
        }
        return false;
    }

    return {
        checkBrowser: checkBrowser,
        isElectronBrowser: isElectronBrowser
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.colorSelectionWidget = (function() {
    let color = null;
    let parentElementId = null;
    let triggerElementId = null;
    let setColorDelegate = null;
    let isOpen = false;
    let $colorPickerWidget = null;

    function isPickerOpen(parentId) {
        return isOpen && (parentElementId === parentId);
    }

    function setParams(params) {
        color = params.color;
        parentElementId = params.parentElementId;
        triggerElementId = params.triggerElementId;
        setColorDelegate = params.setColorDelegate;
    }

    function apply() {
        document.getElementById('color-picker-red').value = color[0];
        document.getElementById('color-picker-green').value = color[1];
        document.getElementById('color-picker-blue').value = color[2];

        let $triggerBtn = document.getElementById(triggerElementId);
        $triggerBtn.style.backgroundColor =
            'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
        if (color[0] + color[1] + color[2] < 3 * 120) {
            $triggerBtn.style.color = 'rgb(255,255,255)';
        } else {
            $triggerBtn.style.color = 'rgb(0,0,0)';
        }
    }

    function closePicker() {
        if (isOpen) {
            wpd.graphicsWidget.removeTool();
            isOpen = false;
        }
    }

    function startPicker() {
        if (isOpen) {
            return;
        }
        const $parent = document.getElementById(parentElementId);
        if ($colorPickerWidget == null) {
            $colorPickerWidget = document.getElementById('color-picker-widget');
        }
        $parent.appendChild($colorPickerWidget);
        $colorPickerWidget.style.display = "block";
        document.getElementById('color-picker-red').value = color[0];
        document.getElementById('color-picker-green').value = color[1];
        document.getElementById('color-picker-blue').value = color[2];
        renderColorOptions();
        pickColor();
        isOpen = true;
    }

    function renderColorOptions() {
        let $container = document.getElementById('color-picker-dominant-colors');
        let topColors = wpd.appData.getPlotData().getTopColors();
        let colorCount = topColors.length > 10 ? 10 : topColors.length;
        let containerHtml = "";

        for (let colori = 0; colori < colorCount; colori++) {
            let colorString = 'rgb(' + topColors[colori].r + ',' + topColors[colori].g + ',' +
                topColors[colori].b + ');';
            let perc = topColors[colori].percentage.toFixed(3) + "%";
            containerHtml += '<div class="colorOptionBox" style="background-color: ' + colorString +
                '\" title=\"' + perc +
                '" onclick="wpd.colorSelectionWidget.selectTopColor(' + colori +
                ');"></div>';
        }

        $container.innerHTML = containerHtml;
    }

    function pickColor() {
        let tool = new wpd.ColorPickerTool();
        tool.onComplete = function(col) {
            color = col;
            setColorDelegate(col);
            apply();
        };
        tool.onRemove = () => {
            const $parent = document.getElementById(parentElementId);
            $colorPickerWidget.style.display = 'none';
            isOpen = false;
        };
        wpd.graphicsWidget.setTool(tool);
    }

    function setColor() {
        let gui_color = [];
        gui_color[0] = parseInt(document.getElementById('color-picker-red').value, 10);
        gui_color[1] = parseInt(document.getElementById('color-picker-green').value, 10);
        gui_color[2] = parseInt(document.getElementById('color-picker-blue').value, 10);
        color = gui_color;
        setColorDelegate(gui_color);
        apply();
    }

    function selectTopColor(colorIndex) {
        let gui_color = [];
        let topColors = wpd.appData.getPlotData().getTopColors();

        gui_color[0] = topColors[colorIndex].r;
        gui_color[1] = topColors[colorIndex].g;
        gui_color[2] = topColors[colorIndex].b;

        color = gui_color;
        setColorDelegate(gui_color);
        apply();
    }

    function paintFilteredColor(binaryData, maskPixels) {
        let ctx = wpd.graphicsWidget.getAllContexts();
        const imageSize = wpd.graphicsWidget.getImageSize();
        let dataLayer = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        if (maskPixels == null || maskPixels.size === 0) {
            return;
        }

        for (let img_index of maskPixels) {

            if (binaryData.has(img_index)) {
                dataLayer.data[img_index * 4] = 255;
                dataLayer.data[img_index * 4 + 1] = 255;
                dataLayer.data[img_index * 4 + 2] = 0;
                dataLayer.data[img_index * 4 + 3] = 255;
            } else {
                dataLayer.data[img_index * 4] = 0;
                dataLayer.data[img_index * 4 + 1] = 0;
                dataLayer.data[img_index * 4 + 2] = 0;
                dataLayer.data[img_index * 4 + 3] = 120;
            }
        }

        ctx.oriDataCtx.putImageData(dataLayer, 0, 0);
        wpd.graphicsWidget.copyImageDataLayerToScreen();
    }

    return {
        setParams: setParams,
        startPicker: startPicker,
        closePicker: closePicker,
        isOpen: isPickerOpen,
        pickColor: pickColor,
        setColor: setColor,
        selectTopColor: selectTopColor,
        paintFilteredColor: paintFilteredColor
    };
})();

wpd.colorPicker = (function() {
    function getAutoDetectionData() {
        let ds = wpd.tree.getActiveDataset();
        return wpd.appData.getPlotData().getAutoDetectionDataForDataset(ds);
    }

    function getFGPickerParams() {
        let ad = getAutoDetectionData();
        return {
            color: ad.fgColor,
            triggerElementId: 'color-button',
            parentElementId: 'dataset-color-picker-container',
            setColorDelegate: function(col) {
                ad.fgColor = col;
            }
        };
    }

    function getBGPickerParams() {
        let ad = getAutoDetectionData();
        return {
            color: ad.bgColor,
            triggerElementId: 'color-button',
            parentElementId: 'dataset-color-picker-container',
            setColorDelegate: function(col) {
                ad.bgColor = col;
            }
        };
    }

    function init() {
        let $colorBtn = document.getElementById('color-button');
        let $colorDistance = document.getElementById('color-distance-value');
        let autoDetector = getAutoDetectionData();
        let $modeSelector = document.getElementById('color-detection-mode-select');
        let color = null;

        if (autoDetector.colorDetectionMode === 'fg') {
            color = autoDetector.fgColor;
        } else {
            color = autoDetector.bgColor;
        }
        let color_distance = autoDetector.colorDistance;

        $colorBtn.style.backgroundColor = 'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
        $colorBtn.style.color = (color[0] + color[1] + color[2] < 3 * 120) ? "rgb(255,255,255)" : "rgb(0,0,0)";

        $colorDistance.value = color_distance;
        $modeSelector.value = autoDetector.colorDetectionMode;
    }

    function changeColorDistance() {
        let color_distance = parseFloat(document.getElementById('color-distance-value').value);
        getAutoDetectionData().colorDistance = color_distance;
    }

    function testColorDetection() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();

        let ctx = wpd.graphicsWidget.getAllContexts();
        let autoDetector = getAutoDetectionData();
        let imageSize = wpd.graphicsWidget.getImageSize();

        let imageData = ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        autoDetector.generateBinaryData(imageData);
        wpd.graphicsWidget.setRepainter(new wpd.ColorFilterRepainter());
    }

    function startPicker() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        if (getAutoDetectionData().colorDetectionMode === 'fg') {
            wpd.colorSelectionWidget.setParams(getFGPickerParams());
        } else {
            wpd.colorSelectionWidget.setParams(getBGPickerParams());
        }
        wpd.colorSelectionWidget.startPicker();
    }

    function changeDetectionMode() {
        let $modeSelector = document.getElementById('color-detection-mode-select');
        getAutoDetectionData().colorDetectionMode = $modeSelector.value;
        init();
        startPicker();
    }

    return {
        startPicker: startPicker,
        changeDetectionMode: changeDetectionMode,
        changeColorDistance: changeColorDistance,
        init: init,
        testColorDetection: testColorDetection
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.dataSeriesManagement = (function() {
    function datasetWithNameExists(name) {
        const plotData = wpd.appData.getPlotData();
        const dsNameColl = plotData.getDatasetNames();
        if (dsNameColl.indexOf(name) >= 0) {
            return true;
        }
        return false;
    }

    function getDatasetWithNameCount(name) {
        const plotData = wpd.appData.getPlotData();
        const dsNameColl = plotData.getDatasetNames();
        let counter = 0;
        for (const dsName of dsNameColl) {
            if (dsName.startsWith(name)) {
                counter++;
            }
        }
        return counter;
    }

    function getDatasetCount() {
        const plotData = wpd.appData.getPlotData();
        return plotData.getDatasetCount();
    }

    function showAddDataset() {
        const $singleDatasetName = document.getElementById('add-single-dataset-name-input');
        let suffix = getDatasetCount();
        let dsName = wpd.gettext("dataset") + " " + suffix;
        while (datasetWithNameExists(dsName)) {
            suffix++;
            dsName = wpd.gettext("dataset") + " " + suffix;
        }
        $singleDatasetName.value = dsName;
        wpd.popup.show('add-dataset-popup');
    }

    function showRenameDataset() {
        const ds = wpd.tree.getActiveDataset();
        const $dsName = document.getElementById('rename-dataset-name-input');
        $dsName.value = ds.name;
        wpd.popup.show('rename-dataset-popup');
    }

    function renameDataset() {
        const $dsName = document.getElementById('rename-dataset-name-input');
        wpd.popup.close('rename-dataset-popup');

        if (datasetWithNameExists($dsName.value.trim())) {
            wpd.messagePopup.show(wpd.gettext("rename-dataset-error"),
                wpd.gettext("dataset-exists-error"), showRenameDataset);
            return;
        }
        const ds = wpd.tree.getActiveDataset();
        ds.name = $dsName.value.trim();
        wpd.tree.refresh();
        wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + ds.name, true);
    }

    function renameKeypress(e) {
        if (e.key === "Enter") {
            renameDataset();
        }
    }

    function duplicateDataset() {
        const ds = wpd.tree.getActiveDataset();
        if (ds == null) {
            return;
        }
        const plotData = wpd.appData.getPlotData();
        let copyName = ds.name + " copy";
        let suffix = 1;
        while (datasetWithNameExists(copyName)) {
            suffix++;
            copyName = ds.name + " copy " + suffix;
        }

        const copy = new wpd.Dataset();
        copy.name = copyName;
        copy.variableNames = ds.variableNames.slice();
        const color = ds.colorRGB.serialize();
        copy.colorRGB = new wpd.Color(color[0], color[1], color[2], color[3]);
        copy.setMetadataKeys(ds.getMetadataKeys().slice());
        copy.setMetadata(ds.getMetadata());
        copy.setPointGroups(ds.getPointGroups().slice());

        for (const pixel of ds.getAllPixels()) {
            const metadata = pixel.metadata == null ? null : JSON.parse(JSON.stringify(pixel.metadata));
            copy.addPixel(pixel.x, pixel.y, metadata);
        }

        const tuples = ds.getAllTuples();
        for (let t = 0; t < tuples.length; t++) {
            copy.addEmptyTupleAt(t);
            for (let g = 0; g < tuples[t].length; g++) {
                if (tuples[t][g] != null) {
                    copy.addToTupleAt(t, g, tuples[t][g]);
                }
            }
        }

        const axes = plotData.getAxesForDataset(ds);
        if (axes != null) {
            plotData.setAxesForDataset(copy, axes);
        }
        const autoDetectionData = plotData.getAutoDetectionDataForDataset(ds);
        const serialized = autoDetectionData.serialize();
        if (serialized != null) {
            const copyAutoDetection = new wpd.AutoDetectionData();
            copyAutoDetection.deserialize(JSON.parse(JSON.stringify(serialized)));
            plotData.setAutoDetectionDataForDataset(copy, copyAutoDetection);
        }

        plotData.addDataset(copy);
        wpd.appData.getFileManager().addDatasetsToCurrentFile([copy]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().addDatasetsToCurrentPage([copy]);
        }
        wpd.tree.refresh();
        wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + copy.name);
        wpd.events.dispatch("wpd.dataset.add", {
            dataset: copy
        });
    }

    function getDefaultAxes() {
        const fileManager = wpd.appData.getFileManager();
        const plotData = wpd.appData.getPlotData();
        let axesColl = fileManager.filterToCurrentFileAxes(plotData.getAxesColl());
        if (wpd.appData.isMultipage()) {
            const pageManager = wpd.appData.getPageManager();
            axesColl = pageManager.filterToCurrentPageAxes(axesColl);
        }
        if (axesColl.length > 0) {
            return axesColl.slice(-1)[0];
        }
        return null;
    }

    function addSingleDataset() {
        const $singleDatasetName = document.getElementById('add-single-dataset-name-input');

        wpd.popup.close('add-dataset-popup');

        // do not add if this name already exists
        if (datasetWithNameExists($singleDatasetName.value.trim())) {
            wpd.messagePopup.show(wpd.gettext("add-dataset-error"),
                wpd.gettext("dataset-exists-error"),
                function() {
                    wpd.popup.show('add-dataset-popup');
                });
            return;
        }

        const plotData = wpd.appData.getPlotData();
        let ds = new wpd.Dataset();
        ds.name = $singleDatasetName.value.trim();
        plotData.addDataset(ds);
        const defaultAxes = getDefaultAxes();
        if (defaultAxes != null) {
            plotData.setAxesForDataset(ds, defaultAxes);
        }
        wpd.appData.getFileManager().addDatasetsToCurrentFile([ds]);
        if (wpd.appData.isMultipage()) {
            wpd.appData.getPageManager().addDatasetsToCurrentPage([ds]);
        }
        wpd.tree.refresh();
        wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + ds.name);
        // dispatch dataset add event
        wpd.events.dispatch("wpd.dataset.add", {
            dataset: ds
        });
    }

    function addMultipleDatasets() {
        const $dsCount = document.getElementById('add-multiple-datasets-count-input');
        const dsCount = parseInt($dsCount.value, 0);
        wpd.popup.close('add-dataset-popup');
        if (dsCount > 0) {
            const plotData = wpd.appData.getPlotData();
            const fileManager = wpd.appData.getFileManager();
            const isMultipage = wpd.appData.isMultipage();
            let idx = getDatasetCount();
            const prefix = wpd.gettext("dataset") + " ";
            let i = 0;
            let firstNewDataset = null;
            while (i < dsCount) {
                let dsName = prefix + idx;
                if (!datasetWithNameExists(dsName)) {
                    let ds = new wpd.Dataset();
                    ds.name = dsName;
                    if (firstNewDataset == null) {
                        firstNewDataset = ds;
                    }
                    plotData.addDataset(ds);
                    const defaultAxes = getDefaultAxes();
                    if (defaultAxes != null) {
                        plotData.setAxesForDataset(ds, defaultAxes);
                    }
                    fileManager.addDatasetsToCurrentFile([ds]);
                    if (isMultipage) {
                        wpd.appData.getPageManager().addDatasetsToCurrentPage([ds]);
                    }
                    // dispatch dataset add event
                    wpd.events.dispatch("wpd.dataset.add", {
                        dataset: ds
                    });
                    i++;
                }
                idx++;
            }
            wpd.tree.refresh();
            if (firstNewDataset != null) {
                wpd.tree.selectPath("/" + wpd.gettext("datasets") + "/" + firstNewDataset.name);
            }
        } else {
            wpd.messagePopup(wpd.gettext("add-dataset-error"),
                wpd.gettext("add-dataset-count-error"),
                function() {
                    wpd.popup.show('add-dataset-popup');
                });
        }
    }

    function deleteDataset() {
        wpd.okCancelPopup.show(wpd.gettext("delete-dataset"), wpd.gettext("delete-dataset-text"),
            function() {
                const plotData = wpd.appData.getPlotData();
                const ds = wpd.tree.getActiveDataset();
                plotData.deleteDataset(ds);
                wpd.appData.getFileManager().deleteDatasetsFromCurrentFile([ds]);
                if (wpd.appData.isMultipage()) {
                    wpd.appData.getPageManager().deleteDatasetsFromCurrentPage([ds]);
                }
                wpd.tree.refresh();
                wpd.tree.selectPath("/" + wpd.gettext("datasets"));
                // dispatch dataset delete event
                wpd.events.dispatch("wpd.dataset.delete", {
                    dataset: ds
                });
            });
    }

    function changeAxes(axIdx) {
        const plotData = wpd.appData.getPlotData();
        const axesColl = plotData.getAxesColl();
        const ds = wpd.tree.getActiveDataset();
        axIdx = parseInt(axIdx, 10);
        if (axIdx === -1) {
            plotData.setAxesForDataset(ds, null);
        } else if (axIdx >= 0 && axIdx < axesColl.length) {
            plotData.setAxesForDataset(ds, axesColl[axIdx]);
        }
        wpd.tree.refreshPreservingSelection(true);
    }

    function startColorPicker() {
        wpd.graphicsWidget.removeTool();
        wpd.colorSelectionWidget.setParams({
            color: wpd.tree.getActiveDataset().colorRGB.getRGB(),
            triggerElementId: 'dataset-display-color-picker-button',
            parentElementId: 'dataset-display-color-picker-container',
            title: 'Specify Display Color for Digitized Points',
            setColorDelegate: function(col) {
                wpd.tree.getActiveDataset().colorRGB = new wpd.Color(col[0], col[1], col[2]);
                wpd.graphicsWidget.forceHandlerRepaint();
                wpd.tree.refreshPreservingSelection(true);
            }
        });
        wpd.colorSelectionWidget.startPicker();
    }

    // datasets on the current image (and page, for PDFs)
    function getCurrentDatasets() {
        const plotData = wpd.appData.getPlotData();
        let datasets = wpd.appData.getFileManager().filterToCurrentFileDatasets(
            plotData.getDatasets());
        if (wpd.appData.isMultipage()) {
            datasets = wpd.appData.getPageManager().filterToCurrentPageDatasets(datasets);
        }
        return datasets;
    }

    // Remove the points (and point groups) from every dataset on the current
    // image, keeping the datasets themselves (#318)
    function clearAllDatasets() {
        const datasets = getCurrentDatasets().filter(ds =>
            ds.getCount() > 0 || ds.hasPointGroups());
        if (datasets.length === 0) {
            return;
        }
        wpd.okCancelPopup.show(wpd.gettext('clear-all-datasets'),
            wpd.gettext('clear-all-datasets-text'),
            function() {
                datasets.forEach(ds => ds.clearAll());
                wpd.graphicsWidget.removeTool();
                wpd.graphicsWidget.resetData();
                wpd.tree.refreshPreservingSelection(true);
            });
    }

    return {
        clearAllDatasets: clearAllDatasets,
        showAddDataset: showAddDataset,
        showRenameDataset: showRenameDataset,
        renameDataset: renameDataset,
        renameKeypress: renameKeypress,
        addSingleDataset: addSingleDataset,
        addMultipleDatasets: addMultipleDatasets,
        duplicateDataset: duplicateDataset,
        deleteDataset: deleteDataset,
        changeAxes: changeAxes,
        startColorPicker: startColorPicker,
        getDatasetWithNameCount: getDatasetWithNameCount
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.FileManager = class {
    constructor() {
        this.$pageInfoElements = document.getElementsByClassName('paged');
        this.$fileSelectorContainers = document.getElementsByClassName('files');
        this.$navSeparator = document.getElementById('navSeparator');
        this.$fileSelector = document.getElementById('image-file-select');
        this._init();
    }

    _init() {
        this.currentIndex = 0;
        this.pageManagers = {};
        this.undoManagers = {};
        this.axesByFile = {};
        this.datasetsByFile = {};
        this.measurementsByFile = {};
        this.rotationsByFile = {};
        this.files = [];
        this.$navSeparator.hidden = true;
        this._hidePageInfo();

        // listen for page rotations
        wpd.events.removeListener("wpd.image.rotate", this.rotationHandler);
        this.rotationHandler = wpd.events.addListener("wpd.image.rotate", (payload) => {
            // only set rotation information for files with pages
            const pageManager = wpd.appData.getPageManager();
            if (pageManager) {
                pageManager.setRotation(payload.rotation);
            }
        });
    }

    set(files) {
        this.files = files;
        this._initializeInput();
        if (files.length > 1) {
            this._showFileInfo();
        } else {
            this._hideFileInfo();
            this.$navSeparator.hidden = true;
        }
    }

    reset() {
        this._init();
        wpd.appData.setPageManager(null);
    }

    getFiles() {
        return this.files;
    }

    fileCount() {
        return this.files.length;
    }

    currentFileIndex() {
        return this.currentIndex;
    }

    _initializeInput() {
        const labels = Array.prototype.map.call(this.files, file => file.name);
        const values = wpd.utils.integerRange(this.files.length);
        const selected = this.currentIndex;
        this.$fileSelector.innerHTML = wpd.utils.createOptionsHTML(labels, values, selected);
    }

    _showFileInfo() {
        wpd.utils.toggleElementsDisplay(this.$fileSelectorContainers, false);
    }

    _hideFileInfo() {
        wpd.utils.toggleElementsDisplay(this.$fileSelectorContainers, true);
    }

    _showPageInfo() {
        wpd.utils.toggleElementsDisplay(this.$pageInfoElements, false);
    }

    _hidePageInfo() {
        wpd.utils.toggleElementsDisplay(this.$pageInfoElements, true);
    }

    // controlling the display logic for page related elements here so it can
    // be managed after file change
    refreshPageInfo() {
        if (wpd.appData.isMultipage()) {
            this._showPageInfo();
            if (this.files.length > 1) {
                this.$navSeparator.hidden = false;
            }
        } else {
            this._hidePageInfo();
            this.$navSeparator.hidden = true;
        }
    }

    _savePageManager() {
        const pageManager = wpd.appData.getPageManager();
        if (pageManager && !this.pageManagers[this.currentIndex]) {
            this.pageManagers[this.currentIndex] = pageManager;
        }
    }

    _loadPageManager(index) {
        let pageManager = null;
        if (this.pageManagers[index]) {
            pageManager = this.pageManagers[index];
            pageManager.refreshInput();
        }
        wpd.appData.setPageManager(pageManager);
    }

    _saveUndoManager() {
        let undoManager = null;

        // checks for empty undo managers; if so don't save them to avoid unnecessary
        // use of memory
        if (this.pageManagers[this.currentIndex]) {
            undoManager = wpd.appData.getMultipageUndoManager();
        } else {
            undoManager = wpd.appData.getUndoManager();
            // if cannot undo and cannot redo, we assume it's empty
            if (!undoManager.canUndo() && !undoManager.canRedo()) {
                undoManager = null;
            }
        }

        if (undoManager) {
            this.undoManagers[this.currentIndex] = undoManager;
        }
    }

    _loadUndoManager(index) {
        let undoManager = null;
        if (this.undoManagers[index]) {
            undoManager = this.undoManagers[index];
        }
        wpd.appData.setUndoManager(undoManager);
    }

    switch (index) {
        const newIndex = parseInt(index, 10);
        if (newIndex !== this.currentIndex && newIndex > -1 && newIndex <= this.files.length) {
            // save page manager
            this._savePageManager();

            // load or clear page manager
            this._loadPageManager(newIndex);

            // save undo manager
            this._saveUndoManager();

            // load or clear undo manager
            this._loadUndoManager(newIndex);

            // load the file
            wpd.imageManager.loadFromFile(this.files[newIndex], true);

            // update current file index
            this.currentIndex = newIndex;

            // hide sidebars
            wpd.sidebar.clear();

            // refresh the tree
            wpd.tree.refresh();
        }
    }

    addAxesToCurrentFile(axes) {
        wpd.utils.addToCollection(this.axesByFile, this.currentIndex, axes);
    }

    addDatasetsToCurrentFile(datasets) {
        wpd.utils.addToCollection(this.datasetsByFile, this.currentIndex, datasets);
    }

    addMeasurementsToCurrentFile(measurements) {
        wpd.utils.addToCollection(this.measurementsByFile, this.currentIndex, measurements);
    }

    deleteDatasetsFromCurrentFile(datasets) {
        wpd.utils.deleteFromCollection(this.datasetsByFile, this.currentIndex, datasets);
    }

    deleteMeasurementsFromCurrentFile(measurements) {
        wpd.utils.deleteFromCollection(this.measurementsByFile, this.currentIndex, measurements);
    }

    getAxesNameMap() {
        return wpd.utils.invertObject(this.axesByFile);
    }

    getDatasetNameMap() {
        return wpd.utils.invertObject(this.datasetsByFile);
    }

    filterToCurrentFileAxes(axes) {
        return wpd.utils.filterCollection(this.axesByFile, this.currentIndex, axes);
    }

    filterToCurrentFileDatasets(datasets) {
        return wpd.utils.filterCollection(this.datasetsByFile, this.currentIndex, datasets);
    }

    filterToCurrentFileMeasurements(measurements) {
        return wpd.utils.filterCollection(this.measurementsByFile, this.currentIndex, measurements);
    }

    // for use with saving wpd json
    getMetadata() {
        const metadata = {};

        const allMeasurements = wpd.appData.getPlotData().getMeasurementColl();

        // save the latest page manager, in case it hasn't been saved
        this._savePageManager();

        // only include file metadata if there is more than 1 file
        if (this.fileCount() > 1) {
            metadata.file = {
                axes: this.getAxesNameMap(),
                datasets: this.getDatasetNameMap(),
                measurements: allMeasurements.map(ms => wpd.utils.findKey(this.measurementsByFile, ms))
            };
        }

        // only include page and pageLabel metadata if there are page managers saved in the file manager
        if (Object.keys(this.pageManagers).length > 0) {
            // setting axes name maps and dataset name maps to start with an empty object
            // for ease of calling Object.assign later
            let axesNameMaps = [{}];
            let datasetNameMaps = [{}];
            let measurementPageMaps = []; // measurements do not have unique names
            let pageLabelMaps = {};
            let rotationMaps = {};

            // collect metadata from all page managers
            for (const index in this.pageManagers) {
                axesNameMaps.push(this.pageManagers[index].getAxesNameMap());
                datasetNameMaps.push(this.pageManagers[index].getDatasetNameMap());
                measurementPageMaps.push(this.pageManagers[index].getMeasurementPageMap());
                const pageLabelMap = this.pageManagers[index].getPageLabelMap();
                if (Object.keys(pageLabelMap).length) {
                    pageLabelMaps[index] = pageLabelMap;
                }
                const rotationMap = this.pageManagers[index].getRotationMap();
                if (Object.keys(rotationMap).length) {
                    rotationMaps[index] = rotationMap;
                }
            }

            metadata.page = {
                axes: Object.assign.apply(null, axesNameMaps),
                datasets: Object.assign.apply(null, datasetNameMaps),
                measurements: allMeasurements.map(ms => {
                    for (const measurementPageMap of measurementPageMaps) {
                        const foundPage = wpd.utils.findKey(measurementPageMap, ms);
                        if (foundPage) {
                            return foundPage;
                        }
                    }
                })
            };

            if (Object.keys(pageLabelMaps).length || Object.keys(rotationMaps).length) {
                metadata.misc = {};

                // include page label maps by file in the miscellaneous category
                if (Object.keys(pageLabelMaps).length) {
                    metadata.misc.pageLabel = pageLabelMaps;
                }

                // include rotation maps by file in the miscellaneous category
                if (Object.keys(rotationMaps).length) {
                    metadata.misc.rotation = rotationMaps;
                }
            }
        }

        return metadata;
    }

    // for use when loading wpd json
    loadMetadata(metadata) {
        let fileManager = this;

        // load file metadata
        if (metadata.file) {
            fileManager.axesByFile = metadata.file.axes || {};
            fileManager.datasetsByFile = metadata.file.datasets || {};
            fileManager.measurementsByFile = metadata.file.measurements || {};
        } else {
            // if there does not exist file indexes, assume there is only one file and
            // associate all data collections with the only file
            fileManager.axesByFile['0'] = wpd.appData.getPlotData().getAxesColl().slice();
            fileManager.datasetsByFile['0'] = wpd.appData.getPlotData().getDatasets().slice();
            fileManager.measurementsByFile['0'] = wpd.appData.getPlotData().getMeasurementColl().slice();
        }

        let files = [];
        for (let index = 0; index < fileManager.files.length; index++) {
            let filePromise = null
            if (fileManager.files[index].type === 'application/pdf') {
                // if the first file is a pdf, it has already been loaded with a page manager
                // save the page manager
                if (index === 0) {
                    fileManager._savePageManager();
                } else {
                    filePromise = new Promise((resolve, reject) => {
                        let reader = new FileReader();
                        reader.onload = function() {
                            pdfjsLib.getDocument({ url: reader.result }).promise.then(pdf => resolve(pdf));
                        };
                        reader.readAsDataURL(this.files[index]);
                    });
                }
            }
            files.push(filePromise);
        }

        return Promise.all(files).then(files => {
            for (let index = 0; index < files.length; index++) {
                let pageData = {};

                // only supporting pages in pdf files for now, this should include tiff files
                // in the future
                if (fileManager.files[index].type === 'application/pdf') {
                    if (files[index] !== null) {
                        // initialize page managers
                        fileManager.pageManagers[index] = wpd.imageManager.initializePDFManager(
                            files[index],
                            true
                        );
                    }

                    // load page metadata
                    if (metadata.page) {
                        let pageAxes = {};
                        let pageDatasets = {};
                        let pageMeasurements = {};

                        for (const page in metadata.page.axes) {
                            pageAxes[page] = metadata.page.axes[page].filter(ax => {
                                return fileManager.axesByFile[index] &&
                                    fileManager.axesByFile[index].indexOf(ax) > -1;
                            });
                        }
                        for (const page in metadata.page.datasets) {
                            pageDatasets[page] = metadata.page.datasets[page].filter(ds => {
                                return fileManager.datasetsByFile[index] &&
                                    fileManager.datasetsByFile[index].indexOf(ds) > -1;
                            });
                        }
                        for (const page in metadata.page.measurements) {
                            pageMeasurements[page] = metadata.page.measurements[page].filter(ms => {
                                return fileManager.measurementsByFile[index] &&
                                    fileManager.measurementsByFile[index].indexOf(ms) > -1;
                            });
                        }

                        Object.assign(pageData, {
                            axes: pageAxes,
                            datasets: pageDatasets,
                            measurements: pageMeasurements
                        });
                    }
                }

                // load miscellaneous metadata
                if (metadata.misc) {
                    // load page labels
                    if (metadata.misc.pageLabel) {
                        if (fileManager.pageManagers.hasOwnProperty(index)) {
                            Object.assign(pageData, {
                                pageLabels: metadata.misc.pageLabel[index]
                            });
                        }
                    }

                    // load page rotations
                    if (metadata.misc.rotation) {
                        if (fileManager.pageManagers.hasOwnProperty(index)) {
                            Object.assign(pageData, {
                                rotations: metadata.misc.rotation[index]
                            });
                        }
                    }
                }

                // load page data into page manager
                if (fileManager.pageManagers.hasOwnProperty(index)) {
                    if (Object.keys(pageData).length) {
                        fileManager.pageManagers[index].loadPageData(pageData);
                    }

                    // refresh the page select input for the first file
                    if (index === 0) {
                        fileManager.pageManagers[index].refreshInput();
                    }
                }
            }
            wpd.tree.refresh();
        });
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.gridDetection = (function() {
    function start() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();
        wpd.sidebar.show('grid-detection-sidebar');
        sidebarInit();
    }

    function sidebarInit() {
        let $colorPickerBtn = document.getElementById('grid-color-picker-button');
        let $backgroundMode = document.getElementById('grid-background-mode');
        let autodetector = wpd.appData.getPlotData().getGridDetectionData();
        let color = autodetector.lineColor;
        let backgroundMode = autodetector.gridBackgroundMode;

        if (color != null) {
            $colorPickerBtn.style.backgroundColor =
                'rgb(' + color[0] + ',' + color[1] + ',' + color[2] + ')';
            if (color[0] + color[1] + color[2] < 200) {
                $colorPickerBtn.style.color = 'rgb(255,255,255)';
            } else {
                $colorPickerBtn.style.color = 'rgb(0,0,0)';
            }
        }

        $backgroundMode.checked = backgroundMode;
    }

    function markBox() {
        let tool = new wpd.GridBoxTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function viewMask() {
        let tool = new wpd.GridViewMaskTool();
        wpd.graphicsWidget.setTool(tool);
    }

    function clearMask() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.appData.getPlotData().getGridDetectionData().gridMask = {
            xmin: null,
            xmax: null,
            ymin: null,
            ymax: null,
            pixels: new Set()
        };
        wpd.graphicsWidget.resetData();
    }

    function grabMask() {
        // Mask is just a list of pixels with the yellow color in the data layer
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();
        let maskDataPx = ctx.oriDataCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        let maskData = new Set();
        let mi = 0;
        let autoDetector = wpd.appData.getPlotData().getGridDetectionData();

        for (let i = 0; i < maskDataPx.data.length; i += 4) {
            if (maskDataPx.data[i] === 255 && maskDataPx.data[i + 1] === 255 &&
                maskDataPx.data[i + 2] === 0) {

                maskData.add(i / 4);
                mi++;

                let x = parseInt((i / 4) % imageSize.width, 10);
                let y = parseInt((i / 4) / imageSize.width, 10);

                if (mi === 1) {
                    autoDetector.gridMask.xmin = x;
                    autoDetector.gridMask.xmax = x;
                    autoDetector.gridMask.ymin = y;
                    autoDetector.gridMask.ymax = y;
                } else {
                    if (x < autoDetector.gridMask.xmin) {
                        autoDetector.gridMask.xmin = x;
                    }
                    if (x > autoDetector.gridMask.xmax) {
                        autoDetector.gridMask.xmax = x;
                    }
                    if (y < autoDetector.gridMask.ymin) {
                        autoDetector.gridMask.ymin = y;
                    }
                    if (y > autoDetector.gridMask.ymax) {
                        autoDetector.gridMask.ymax = y;
                    }
                }
            }
        }
        autoDetector.gridMask.pixels = maskData;
    }

    function run() {

        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();

        // For now, just reset before detecting, otherwise users will get confused:
        reset();

        let autoDetector = wpd.appData.getPlotData().getGridDetectionData();
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();
        let $xperc = document.getElementById('grid-horiz-perc');
        let $yperc = document.getElementById('grid-vert-perc');
        let horizEnable = document.getElementById('grid-horiz-enable').checked;
        let vertEnable = document.getElementById('grid-vert-enable').checked;
        let backgroundMode = document.getElementById('grid-background-mode').checked;
        let plotData = wpd.appData.getPlotData();

        if (autoDetector.backupImageData == null) {
            autoDetector.backupImageData =
                ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        }

        let imageData = ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        autoDetector.generateBinaryData(imageData);

        // gather detection parameters from GUI

        wpd.gridDetectionCore.setHorizontalParameters(horizEnable, $xperc.value);
        wpd.gridDetectionCore.setVerticalParameters(vertEnable, $yperc.value);
        autoDetector.gridData = wpd.gridDetectionCore.run(autoDetector);

        // edit image
        wpd.graphicsWidget.runImageOp(removeGridLinesOp);

        // cleanup memory
        wpd.appData.getPlotData().getGridDetectionData().gridData = null;
    }

    function resetImageOp(idata, width, height) {
        let bkImg = wpd.appData.getPlotData().getGridDetectionData().backupImageData;

        for (let i = 0; i < bkImg.data.length; i++) {
            idata.data[i] = bkImg.data[i];
        }

        return {
            imageData: idata,
            width: width,
            height: height,
            keepZoom: true
        };
    }

    function reset() {
        wpd.graphicsWidget.removeTool();
        wpd.appData.getPlotData().getGridDetectionData().gridData = null;
        wpd.graphicsWidget.removeRepainter();
        wpd.graphicsWidget.resetData();

        let plotData = wpd.appData.getPlotData();
        if (plotData.getGridDetectionData().backupImageData != null) {
            wpd.graphicsWidget.runImageOp(resetImageOp);
        }
    }

    function removeGridLinesOp(idata, width, height) {
        /* image op to remove grid lines */
        let gridData = wpd.appData.getPlotData().getGridDetectionData().gridData;
        let bgColor = wpd.appData.getPlotData().getTopColors()[0];

        if (bgColor == null) {
            bgColor = {
                r: 255,
                g: 0,
                b: 0
            };
        }

        if (gridData != null) {
            for (let rowi = 0; rowi < height; rowi++) {
                for (let coli = 0; coli < width; coli++) {
                    let pindex = 4 * (rowi * width + coli);
                    if (gridData.has(pindex / 4)) {
                        idata.data[pindex] = bgColor.r;
                        idata.data[pindex + 1] = bgColor.g;
                        idata.data[pindex + 2] = bgColor.b;
                        idata.data[pindex + 3] = 255;
                    }
                }
            }
        }

        return {
            imageData: idata,
            width: width,
            height: height
        };
    }

    function startColorPicker() {
        wpd.colorSelectionWidget.setParams({
            color: wpd.appData.getPlotData().getGridDetectionData().lineColor,
            triggerElementId: 'grid-color-picker-button',
            parentElementId: 'grid-color-picker-container',
            setColorDelegate: function(
                col) {
                wpd.appData.getPlotData().getGridDetectionData().lineColor = col;
            }
        });
        wpd.colorSelectionWidget.startPicker();
    }

    function testColor() {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.setRepainter(new wpd.GridColorFilterRepainter());

        let autoDetector = wpd.appData.getPlotData().getGridDetectionData();

        changeColorDistance();

        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();
        let imageData = ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);
        autoDetector.generateBinaryData(imageData);

        wpd.colorSelectionWidget.paintFilteredColor(autoDetector.binaryData,
            autoDetector.gridMask.pixels);
    }

    function changeColorDistance() {
        let color_distance = parseFloat(document.getElementById('grid-color-distance').value);
        wpd.appData.getPlotData().getGridDetectionData().colorDistance = color_distance;
    }

    function changeBackgroundMode() {
        let backgroundMode = document.getElementById('grid-background-mode').checked;
        wpd.appData.getPlotData().getGridDetectionData().gridBackgroundMode = backgroundMode;
    }

    return {
        start: start,
        markBox: markBox,
        clearMask: clearMask,
        viewMask: viewMask,
        grabMask: grabMask,
        startColorPicker: startColorPicker,
        changeColorDistance: changeColorDistance,
        changeBackgroundMode: changeBackgroundMode,
        testColor: testColor,
        run: run,
        reset: reset
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Each translation is built as its own page (index.html, index.de_DE.html,
// offline.ja.html, ...). Return the page for `lang` that corresponds to
// `pathname`, e.g. ("/wpd/index.html", "de_DE") -> "/wpd/index.de_DE.html".
wpd.languagePagePath = function(pathname, lang) {
    const slash = pathname.lastIndexOf('/');
    const dir = pathname.substring(0, slash + 1);
    const file = pathname.substring(slash + 1) || 'index.html';
    const match = file.match(/^(.*?)(\.(zh_CN|fr_FR|de_DE|ru|ja))?\.html$/);
    const base = match ? match[1] : 'index';
    return dir + base + (lang === 'en_US' ? '' : '.' + lang) + '.html';
};

wpd.switchLanguage = function(lang) {
    const path = wpd.languagePagePath(window.location.pathname, lang);
    if (path !== window.location.pathname) {
        // the usual "leave page?" prompt still guards unsaved work
        window.location.href = path + window.location.search + window.location.hash;
    }
};

wpd.gettext = function(stringId) {
    let $str = document.getElementById('i18n-string-' + stringId);
    if ($str) {
        return $str.innerHTML;
    }
    return 'i18n string';
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.imageEditing = {
    showImageInfo: function() {
        let $imageDimensions = document.getElementById('image-info-dimensions');
        let imageInfo = wpd.imageManager.getImageInfo();
        $imageDimensions.innerHTML = '(' + imageInfo.width + 'x' + imageInfo.height + ')';

        if (wpd.appData.isMultipage()) {
            let $imagePages = document.getElementById('image-info-pages');
            $imagePages.innerHTML = wpd.appData.getPageManager().pageCount();
        }
        wpd.popup.show('image-info-popup');
    },

    startImageCrop: function() {
        wpd.graphicsWidget.setTool(new wpd.CropTool());
    },

    startPerspective: function() {
        wpd.popup.show('perspective-info');
    },

    startPerspectiveConfirmed: function() {

    },

    undo: function() {
        wpd.appData.getUndoManager().undo();
    },

    redo: function() {
        wpd.appData.getUndoManager().redo();
    }
};

wpd.ReversibleAction = class {
    constructor() {}
    execute() {}
    undo() {}
};

wpd.CropImageAction = class extends wpd.ReversibleAction {
    constructor(x0, y0, x1, y1) {
        super();
        this._x0 = x0;
        this._y0 = y0;
        this._x1 = x1;
        this._y1 = y1;
        this._originalImage = null;
    }

    execute() {
        // store current image for undo
        let ctx = wpd.graphicsWidget.getAllContexts();
        let imageSize = wpd.graphicsWidget.getImageSize();
        this._originalImage = ctx.oriImageCtx.getImageData(0, 0, imageSize.width, imageSize.height);

        const width = Math.floor(this._x1 - this._x0);
        const height = Math.floor(this._y1 - this._y0);

        // crop image
        let croppedImage = ctx.oriImageCtx.getImageData(this._x0, this._y0, width, height);
        let croppedWidth = Math.abs(width);
        let croppedHeight = Math.abs(height);

        // replace current image with cropped image
        let imageOp = function(imageData, width, height) {
            return {
                imageData: croppedImage,
                width: croppedWidth,
                height: croppedHeight,
                keepZoom: true
            };
        };

        wpd.graphicsWidget.runImageOp(imageOp);
    }

    undo() {
        // set the saved image
        let originalImage = this._originalImage;
        let imageOp = function(imageData, width, height) {
            return {
                imageData: originalImage,
                width: originalImage.width,
                height: originalImage.height
            };
        };

        // call all dependent UI elements
        wpd.graphicsWidget.runImageOp(imageOp);
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.imageManager = (function() {
    let _firstLoad = true;
    let _newLoad = false;
    let _imageInfo = {
        width: 0,
        height: 0
    };

    function saveImage() {
        wpd.graphicsWidget.saveImage();
    }

    function load() {
        let $input = document.getElementById('fileLoadBox');
        if ($input.files.length > 0) {
            _newLoad = true;
            initializeFileManager($input.files);
            wpd.appData.setPageManager(null);
            loadFromFile($input.files[0]);
        }
        wpd.popup.close('loadNewImage');
    }

    function loadFromFile(imageFile, resumedProject) {
        return new Promise((resolve, reject) => {
            if (imageFile.type.match("image.*")) {
                wpd.busyNote.show();
                let reader = new FileReader();
                reader.onload = function() {
                    let url = reader.result;
                    loadFromURL(url, resumedProject).then(resolve, reject);
                };
                reader.onerror = function() {
                    showLoadError(reader.error, reject);
                };
                reader.readAsDataURL(imageFile);
            } else if (imageFile.type == "application/pdf") {
                wpd.busyNote.show();
                let reader = new FileReader();
                reader.onload = function() {
                    let pdfurl = reader.result;
                    pdfjsLib.GlobalWorkerOptions.workerSrc = "node_modules/pdfjs-dist/build/pdf.worker.min.mjs";
                    pdfjsLib.getDocument({
                        url: pdfurl
                    }).promise.then(function(pdf) {
                        const existingPageManager = wpd.appData.getPageManager();
                        if (existingPageManager) {
                            existingPageManager.renderPage(existingPageManager.currentPage()).then(resolve);
                        } else {
                            const pdfManager = initializePDFManager(pdf);
                            pdfManager.renderPage(1).then(resolve);
                            wpd.appData.setPageManager(pdfManager);
                        }
                    }).catch(function(err) {
                        showLoadError(err, reject);
                    });
                };
                reader.onerror = function() {
                    showLoadError(reader.error, reject);
                };
                reader.readAsDataURL(imageFile);
            } else {
                console.log(imageFile.type);
                wpd.messagePopup.show(wpd.gettext('invalid-file'),
                    wpd.gettext('invalid-file-text'));
                reject(new Error("unsupported file type: " + imageFile.type));
            }
        });
    }

    // The browser could not decode the file (e.g. a TIFF outside Safari, or
    // a corrupt image/PDF). Without this the busy note stays up forever.
    function showLoadError(err, reject) {
        console.log(err);
        wpd.busyNote.close();
        wpd.messagePopup.show(wpd.gettext('invalid-file'),
            wpd.gettext('image-decode-error-text'));
        reject(err instanceof Error ? err : new Error("could not load file"));
    }

    function loadFromURL(url, resumedProject) {
        return new Promise((resolve, reject) => {
            let image = new Image();
            image.onload = function() {
                _setImage(image, resumedProject);
                resolve();
            };
            image.onerror = function() {
                showLoadError(new Error("could not decode image"), reject);
            };
            image.src = url;
        });
    }

    function _setImage(image, resumedProject) {
        if (_newLoad) {
            wpd.appData.reset();
            wpd.sidebar.clear();
        }
        const pageManager = wpd.appData.getPageManager();
        if (pageManager) {
            wpd.graphicsWidget.setRotation(pageManager.getRotation());
        }
        let imageData = wpd.graphicsWidget.loadImage(image);
        wpd.appData.plotLoaded(imageData);
        wpd.busyNote.close();
        if (_newLoad) {
            wpd.tree.refresh();
        } else {
            wpd.tree.refreshPreservingSelection();
        }
        if (_firstLoad) {
            wpd.sidebar.show('start-sidebar');
        } else if (!resumedProject) {
            wpd.calibrateAxesDialog.open();
        }
        _firstLoad = false;
        _newLoad = false;
        _imageInfo = {
            width: imageData.width,
            height: imageData.height
        };
    }

    function getImageInfo() {
        return _imageInfo;
    }

    function initializeFileManager(files) {
        const fileManager = wpd.appData.getFileManager();
        fileManager.reset();
        fileManager.set(files);
    }

    function initializePDFManager(pdf, skipInputRefresh) {
        const pdfManager = new wpd.PDFManager();
        pdfManager.init(pdf, skipInputRefresh);
        return pdfManager;
    }

    return {
        saveImage: saveImage,
        loadFromURL: loadFromURL,
        loadFromFile: loadFromFile,
        load: load,
        getImageInfo: getImageInfo,
        initializeFileManager: initializeFileManager,
        initializePDFManager: initializePDFManager
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};
wpd.acquireData = (function() {
    let dataset, axes;

    function load() {
        dataset = getActiveDataset();
        axes = getAxes();

        if (axes == null) {
            wpd.messagePopup.show(wpd.gettext('dataset-no-calibration'),
                wpd.gettext('calibrate-dataset'));
        } else {
            wpd.graphicsWidget.removeTool();
            wpd.graphicsWidget.resetData();
            showSidebar();
            wpd.autoExtraction.start();
            wpd.dataPointCounter.setCount();
            wpd.graphicsWidget.removeTool();
            wpd.graphicsWidget.setRepainter(new wpd.DataPointsRepainter(axes, dataset));

            manualSelection();

            wpd.graphicsWidget.forceHandlerRepaint();
            wpd.dataPointCounter.setCount(dataset.getCount());
        }
    }

    function getActiveDataset() {
        return wpd.tree.getActiveDataset();
    }

    function getAxes() {
        return wpd.appData.getPlotData().getAxesForDataset(getActiveDataset());
    }

    function manualSelection() {
        const tool = new wpd.ManualSelectionTool(axes, dataset);
        wpd.graphicsWidget.setTool(tool);
    }

    function deletePoint() {
        const tool = new wpd.DeleteDataPointTool(axes, dataset);
        wpd.graphicsWidget.setTool(tool);
    }

    function confirmedClearAll() {
        dataset.clearAll();
        wpd.pointGroups.hideControls();
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.resetData();
        wpd.dataPointCounter.setCount(dataset.getCount());
        wpd.graphicsWidget.removeRepainter();
    }

    function clearAll() {
        if (dataset.getCount() <= 0 && !dataset.hasPointGroups()) {
            return;
        }
        wpd.okCancelPopup.show(wpd.gettext('clear-data-points'),
            wpd.gettext('clear-data-points-text'), confirmedClearAll,
            function() {});
    }

    function undo() {
        dataset.removeLastPixel();
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.forceHandlerRepaint();
        wpd.dataPointCounter.setCount(dataset.getCount());
    }

    function showSidebar() {
        wpd.sidebar.show('acquireDataSidebar');
        updateControlVisibility();
        wpd.dataPointCounter.setCount(dataset.getCount());
    }

    function updateControlVisibility() {
        const $editLabelsBtn = document.getElementById('edit-data-labels');
        if (axes instanceof wpd.BarAxes) {
            $editLabelsBtn.style.display = 'inline-block';
        } else {
            $editLabelsBtn.style.display = 'none';
        }
    }

    function adjustPoints() {
        wpd.graphicsWidget.setTool(new wpd.AdjustDataPointTool(axes, dataset));
    }

    function editLabels() {
        // this should only trigger the tool if the axes type is bar
        if (axes instanceof wpd.BarAxes) {
            wpd.graphicsWidget.setTool(new wpd.EditLabelsTool(axes, dataset));
        }
    }

    function switchToolOnKeyPress(alphaKey) {
        switch (alphaKey) {
            case 'd':
                deletePoint();
                break;
            case 'a':
                manualSelection();
                break;
            case 's':
                adjustPoints();
                break;
            case 'e':
                editLabels();
                break;
            default:
                break;
        }
    }

    function isToolSwitchKey(keyCode) {
        if (wpd.keyCodes.isAlphabet(keyCode, 'a') || wpd.keyCodes.isAlphabet(keyCode, 's') ||
            wpd.keyCodes.isAlphabet(keyCode, 'd') || wpd.keyCodes.isAlphabet(keyCode, 'e')) {
            return true;
        }
        return false;
    }

    return {
        load: load,
        manualSelection: manualSelection,
        adjustPoints: adjustPoints,
        deletePoint: deletePoint,
        clearAll: clearAll,
        undo: undo,
        showSidebar: showSidebar,
        switchToolOnKeyPress: switchToolOnKeyPress,
        isToolSwitchKey: isToolSwitchKey,
        editLabels: editLabels
    };
})();

wpd.dataPointLabelEditor = (function() {
    let ds, ptIndex, tool;

    function show(dataset, pointIndex, initTool) {
        const pixel = dataset.getPixel(pointIndex),
            originalLabel = pixel.metadata.label;

        ds = dataset;
        ptIndex = pointIndex;
        tool = initTool;

        wpd.graphicsWidget.removeTool();

        // show popup window with originalLabel in the input field.
        wpd.popup.show('data-point-label-editor');
        const $labelField = document.getElementById('data-point-label-field');
        $labelField.value = originalLabel;
        $labelField.focus();
    }

    function ok() {
        const newLabel = document.getElementById('data-point-label-field').value;

        if (newLabel != null && newLabel.length > 0) {
            // fetch metadata and override values
            const pixel = ds.getPixel(ptIndex);
            let metadata = {};
            if (pixel.metadata != null) {
                metadata = pixel.metadata;
            }

            metadata.label = newLabel;

            // set label
            ds.setMetadataAt(ptIndex, metadata);

            // refresh graphics
            wpd.graphicsWidget.resetData();
            wpd.graphicsWidget.forceHandlerRepaint();
        }

        wpd.popup.close('data-point-label-editor');
        wpd.graphicsWidget.setTool(tool);
    }

    function cancel() {
        // just close the popup
        wpd.popup.close('data-point-label-editor');
        wpd.graphicsWidget.setTool(tool);
    }

    function keydown(ev) {
        if (wpd.keyCodes.isEnter(ev.keyCode)) {
            ok();
        } else if (wpd.keyCodes.isEsc(ev.keyCode)) {
            cancel();
        }
        ev.stopPropagation();
    }

    return {
        show: show,
        ok: ok,
        cancel: cancel,
        keydown: keydown
    };
})();

wpd.dataPointValueOverrideEditor = (function() {
    let ds, ax, axLabels, ptIndexes, tool;

    const editorID = 'data-point-value-override-editor';
    const tableID = 'data-point-value-override-editor-table';
    const resetFlagID = 'data-point-value-override-revert-flag';

    const labelBaseID = 'data-point-value-override-field-label-';
    const fieldBaseID = 'data-point-value-override-field-';
    const indicatorBaseID = 'data-point-value-override-indicator-';

    const multiplePointsSelectedMessage = 'Multiple points selected';
    const multipleOverridesExistMessage = 'Multiple override values';
    const someOverridesExistMessage = 'Some values overridden';

    function _init(dataset, axes, pointIndexes, initTool) {
        ds = dataset;
        ax = axes;
        ptIndexes = pointIndexes;
        tool = initTool;

        // filter out bar chart "Label" axis
        axLabels = axes.getAxesLabels()
            .map(label => label.toLowerCase())
            .filter(label => label !== 'label');

        // generate the table row HTML using axes labels to label input fields
        document.getElementById(tableID).innerHTML = _getTableRowsHTML();

        // avoid handler collisions
        wpd.graphicsWidget.removeTool();

        // reselect point, display tool mask, and repaint to keep displaying the selected point
        dataset.selectPixels(pointIndexes);
        initTool.displayMask();
        wpd.graphicsWidget.forceHandlerRepaint();

        // bind keydown listener so esc key closes the popup properly
        window.addEventListener('keydown', keydown, false);
    }

    function _getTableRowsHTML() {
        let html = '';

        axLabels.forEach(label => {
            let displayLabel = wpd.utils.toSentenceCase(label);

            // display "Value" instead of "Y" for bar chart values
            if (ax instanceof wpd.BarAxes && label === 'y') {
                displayLabel = wpd.utils.toSentenceCase('value');
            }

            html += '<tr>';

            // row label
            html += '<td>';
            html += '<span id="' + labelBaseID + label + '">';
            html += displayLabel + '</span>:';
            html += '</td>';

            // row input
            html += '<td>';
            html += '<input type="text" id="' + fieldBaseID + label + '"';
            html += ' onkeydown="wpd.dataPointValueOverrideEditor.keydown(event);" />';
            html += '</td>';

            // row overridden indicator
            html += '<td>';
            html += '<span id="' + indicatorBaseID + label + '"';
            html += ' hidden>&#8682;</span>';
            html += '</td>';

            html += '</tr>';
        });

        return html;
    }

    function show(dataset, axes, pointIndexes, initTool) {
        // initialize popup
        _init(dataset, axes, pointIndexes, initTool);

        // show popup window
        wpd.popup.show(editorID);

        const displayValues = {};

        // variables for checking if each value on points have been overridden
        // and if all override values for each field are the same across all
        // selected points
        const isAllOverridden = {};
        const isSomeOverridden = {};
        const overrideValuesByField = {};

        // initialize information collection variables
        axLabels.forEach(label => {
            isAllOverridden[label] = true;
            isSomeOverridden[label] = false;
            overrideValuesByField[label] = [];
        });

        // go through each selected point and collect values for display
        pointIndexes.forEach(index => {
            const pixel = dataset.getPixel(index);
            const originals = _getDataFromPixel(pixel);

            // if metadata on the pixel exists, display saved override values
            // if not, display current values
            let overrides = {};
            if (pixel.metadata != null && pixel.metadata.hasOwnProperty('overrides')) {
                overrides = pixel.metadata.overrides;
            }

            // for each original calculated value, if there exists an override, display
            // the override value instead of the original value
            axLabels.forEach(label => {
                if (!overrides.hasOwnProperty(label)) {
                    // no override value, use original calculated value
                    displayValues[label] = originals[label];

                    isAllOverridden[label] = false;
                } else {
                    // override value exists, use override value
                    displayValues[label] = overrides[label];

                    overrideValuesByField[label].push(overrides[label]);

                    isSomeOverridden[label] = true;
                }
            });
        });

        // for each field: set display values, show/hide overridden icons,
        // and display appropriate placeholder text if applicable
        axLabels.forEach(label => {
            const $field = document.getElementById(fieldBaseID + label);
            const $overriddenIndicator = document.getElementById(indicatorBaseID + label);

            if (isSomeOverridden[label]) {
                if (isAllOverridden[label]) {
                    // check if all overridden values are the same
                    const hasSameValue = (value) => value === overrideValuesByField[label][0];

                    if (overrideValuesByField[label].every(hasSameValue)) {
                        // get the first set of values in displayValues if all overrides
                        // are the same value
                        $field.value = displayValues[label];
                    } else {
                        $field.placeholder = multipleOverridesExistMessage;
                    }
                } else {
                    $field.placeholder = someOverridesExistMessage;
                }

                // display value overridden indicator
                $overriddenIndicator.hidden = false;
            } else {
                // single point
                if (pointIndexes.length === 1) {
                    $field.value = displayValues[label];
                } else {
                    // none overridden, clear inputs
                    $field.placeholder = multiplePointsSelectedMessage;
                }

                // hide value overridden indicator
                $overriddenIndicator.hidden = true;
            }
        });
    }

    function ok() {
        // process each selected point
        ptIndexes.forEach(index => {
            if (!_isReset()) {
                // fetch original values by converting pixel coordinates to values
                const pixel = ds.getPixel(index);
                const originals = _getDataFromPixel(pixel);

                // fetch metadata and override values
                let metadata = {};
                let overrides = {};
                if (pixel.metadata != null) {
                    metadata = pixel.metadata;

                    if (pixel.metadata.hasOwnProperty('overrides')) {
                        overrides = metadata.overrides;
                    }
                }

                const metadataKeys = ds.getMetadataKeys();

                const newOverrides = {};
                let hasChanges = false;

                // fetch and process each input field values
                axLabels.forEach(label => {
                    let newValue = document.getElementById(fieldBaseID + label).value;

                    // given value differs from the original calculated value
                    if (originals[label] != newValue) {
                        // given value is not null and has length
                        if (newValue != null && newValue.length > 0) {
                            hasChanges = true;

                            // convert numeric strings to float
                            if (!isNaN(newValue)) {
                                newValue = parseFloat(newValue);
                            }

                            // collect given value
                            newOverrides[label] = newValue;

                            // set overrides metadata keys for dataset if not been set
                            if (metadataKeys.indexOf('overrides') < 0) {
                                ds.setMetadataKeys([...metadataKeys, 'overrides']);
                            }
                        } else {
                            if (overrides.hasOwnProperty(label)) {
                                hasChanges = true;

                                // preserve previous override value if it exists
                                newOverrides[label] = overrides[label];
                            }
                        }
                    }
                });

                // if any value is overridden, set the metadata
                if (hasChanges) {
                    metadata.overrides = newOverrides;

                    // set value
                    ds.setMetadataAt(index, metadata);

                    // refresh graphics
                    wpd.graphicsWidget.resetData();
                } else {
                    _resetMetadataAt(index);
                }
            } else {
                // if reset flag is set, skip the checks and remove metadata on
                // selected points
                _resetMetadataAt(index);
            }
        });

        _closePopup();
    }

    function cancel() {
        _closePopup();
    }

    function keydown(ev) {
        if (wpd.keyCodes.isEnter(ev.keyCode)) {
            ok();
        } else if (wpd.keyCodes.isEsc(ev.keyCode)) {
            cancel();
        }
        ev.stopPropagation();
    }

    function clear() {
        // set reset flag
        _toggleResetFlag(true);

        // process each selected point
        ptIndexes.forEach(index => {
            // convert pixel coordinates to values
            const originals = _getDataFromPixel(ds.getPixel(index));

            // process each field
            axLabels.forEach(label => {
                let $field = document.getElementById(fieldBaseID + label);
                let value;

                // different behavior when multiple points are selected
                if (ptIndexes.length > 1) {
                    value = '';
                    $field.placeholder = multiplePointsSelectedMessage;
                } else {
                    value = originals[label];
                }

                // reset input fields
                document.getElementById(fieldBaseID + label).value = value;

                // hide override indicators
                document.getElementById(indicatorBaseID + label).hidden = true;
            });
        });
    }

    function _getDataFromPixel(pixel) {
        // convert pixel data array into object keyed by axes labels
        // dependent on ordering of labels
        return ax.pixelToData(pixel.x, pixel.y).reduce((object, value, index) => {
            return {
                ...object,
                [axLabels[index]]: value
            };
        }, {});
    }

    function _resetMetadataAt(index) {
        // set the metadata to undefined, effectively removing it
        let newMetadata = undefined;

        if (ax instanceof wpd.BarAxes) {
            // preserve label information if this is a bar chart
            newMetadata = ds.getPixel(index).metadata;

            delete newMetadata.overrides;

            // check if there are any overrides
            const hasOverrides = ds.getAllPixels().some(pixel => {
                if (pixel.metadata && pixel.metadata.hasOwnProperty('overrides')) {
                    return true;
                }
                return false;
            });

            // no overrides left, remove overrides metadata key
            if (!hasOverrides) {
                ds.setMetadataKeys(ds.getMetadataKeys().filter(key => key !== 'overrides'));
            }
        } else {
            // remove metadata keys on the dataset if all have been removed
            if (!ds.hasMetadata()) {
                ds.setMetadataKeys([]);
            }
        }

        ds.setMetadataAt(index, newMetadata);
    }

    function _closePopup() {
        // clear reset flag
        _toggleResetFlag(false);

        // remove popup keydown listener
        window.removeEventListener("keydown", keydown, false);

        wpd.popup.close(editorID);
        wpd.graphicsWidget.setTool(tool);
        tool.toggleOverrideSection(ptIndexes);
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function _toggleResetFlag(enable) {
        let value = '0';

        if (enable) {
            value = '1';
        }

        document.getElementById(resetFlagID).value = value;
    }

    function _isReset() {
        return document.getElementById(resetFlagID).value === '1';
    }

    return {
        show: show,
        ok: ok,
        cancel: cancel,
        keydown: keydown,
        clear: clear
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.measurementModes = {
    distance: {
        name: 'distance',
        connectivity: 2,
        addButtonId: 'add-pair-button',
        deleteButtonId: 'delete-pair-button',
        sidebarId: 'measure-distances-sidebar',
        init: function() {
            const plotData = wpd.appData.getPlotData();
            const fileManager = wpd.appData.getFileManager();
            const distMeasures = fileManager.filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.DistanceMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                if (pageManager.filterToCurrentPageMeasurements(distMeasures).length == 0) {
                    const distMeasure = new wpd.DistanceMeasurement();
                    wpd.measurementModes.assignDefaultAxes(distMeasure);
                    plotData.addMeasurement(distMeasure, true);
                    fileManager.addMeasurementsToCurrentFile([distMeasure]);
                    pageManager.addMeasurementsToCurrentPage([distMeasure]);
                }
            } else {
                if (distMeasures.length == 0) {
                    const distMeasure = new wpd.DistanceMeasurement();
                    wpd.measurementModes.assignDefaultAxes(distMeasure);
                    plotData.addMeasurement(distMeasure);
                    fileManager.addMeasurementsToCurrentFile([distMeasure]);
                }
            }
        },
        getData: function() {
            const plotData = wpd.appData.getPlotData();
            let distMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.DistanceMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                distMeasures = pageManager.filterToCurrentPageMeasurements(distMeasures);
            }
            return distMeasures[0];
        },
        getAxes: function() {
            const plotData = wpd.appData.getPlotData();
            let distMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.DistanceMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                distMeasures = pageManager.filterToCurrentPageMeasurements(distMeasures);
            }
            return plotData.getAxesForMeasurement(distMeasures[0]);
        },
        changeAxes: function(axIdx) {
            const plotData = wpd.appData.getPlotData();
            let distMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.DistanceMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                distMeasures = pageManager.filterToCurrentPageMeasurements(distMeasures);
            }
            let distMeasure = distMeasures[0];
            let axesColl = plotData.getAxesColl();
            if (axIdx == -1) {
                plotData.setAxesForMeasurement(distMeasure, null);
            } else {
                plotData.setAxesForMeasurement(distMeasure, axesColl[axIdx]);
            }
            wpd.tree.refreshPreservingSelection(true);
        }
    },
    angle: {
        name: 'angle',
        connectivity: 3,
        addButtonId: 'add-angle-button',
        deleteButtonId: 'delete-angle-button',
        sidebarId: 'measure-angles-sidebar',
        init: function() {
            const plotData = wpd.appData.getPlotData();
            const fileManager = wpd.appData.getFileManager();
            const angleMeasures = fileManager.filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.AngleMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                if (pageManager.filterToCurrentPageMeasurements(angleMeasures).length == 0) {
                    const angleMeasure = new wpd.AngleMeasurement();
                    plotData.addMeasurement(angleMeasure, true);
                    fileManager.addMeasurementsToCurrentFile([angleMeasure]);
                    pageManager.addMeasurementsToCurrentPage([angleMeasure]);
                }
            } else {
                if (angleMeasures.length == 0) {
                    const angleMeasure = new wpd.AngleMeasurement();
                    plotData.addMeasurement(angleMeasure);
                    fileManager.addMeasurementsToCurrentFile([angleMeasure]);
                }
            }
        },
        getData: function() {
            let plotData = wpd.appData.getPlotData();
            let angleMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.AngleMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                angleMeasures = pageManager.filterToCurrentPageMeasurements(angleMeasures);
            }
            return angleMeasures[0];
        }
    },
    area: {
        name: 'area',
        connectivity: -1,
        addButtonId: 'add-polygon-button',
        deleteButtonId: 'delete-polygon-button',
        sidebarId: 'measure-area-sidebar',
        init: function() {
            const plotData = wpd.appData.getPlotData();
            const fileManager = wpd.appData.getFileManager();
            let areaMeasures = fileManager.filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.AreaMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                areaMeasures = pageManager.filterToCurrentPageMeasurements(areaMeasures);
                if (areaMeasures.length == 0) {
                    const areaMeasure = new wpd.AreaMeasurement();
                    wpd.measurementModes.assignDefaultAxes(areaMeasure);
                    plotData.addMeasurement(areaMeasure, true);
                    fileManager.addMeasurementsToCurrentFile([areaMeasure]);
                    pageManager.addMeasurementsToCurrentPage([areaMeasure]);
                }
            } else {
                if (areaMeasures.length == 0) {
                    const areaMeasure = new wpd.AreaMeasurement();
                    wpd.measurementModes.assignDefaultAxes(areaMeasure);
                    plotData.addMeasurement(areaMeasure);
                    fileManager.addMeasurementsToCurrentFile([areaMeasure]);
                }
            }
        },
        getData: function() {
            const plotData = wpd.appData.getPlotData();
            let areaMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.AreaMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                areaMeasures = pageManager.filterToCurrentPageMeasurements(areaMeasures);
            }
            return areaMeasures[0];
        },
        getAxes: function() {
            const plotData = wpd.appData.getPlotData();
            let areaMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.AreaMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                areaMeasures = pageManager.filterToCurrentPageMeasurements(areaMeasures);
            }
            return plotData.getAxesForMeasurement(areaMeasures[0]);
        },
        changeAxes: function(axIdx) {
            const plotData = wpd.appData.getPlotData();
            let areaMeasures = wpd.appData.getFileManager().filterToCurrentFileMeasurements(
                plotData.getMeasurementsByType(wpd.AreaMeasurement)
            );
            if (wpd.appData.isMultipage()) {
                const pageManager = wpd.appData.getPageManager();
                areaMeasures = pageManager.filterToCurrentPageMeasurements(areaMeasures);
            }
            let areaMeasure = areaMeasures[0];
            let axesColl = plotData.getAxesColl();
            if (axIdx == -1) {
                plotData.setAxesForMeasurement(areaMeasure, null);
            } else {
                plotData.setAxesForMeasurement(areaMeasure, axesColl[axIdx]);
            }
            wpd.tree.refreshPreservingSelection(true);
        }
    }
};

// New distance and area measurements use the most recent Map axes on the
// current image/page (or Image axes if there's no Map axes), so results come
// out in calibrated units rather than pixels without the user having to pick
// the axes from the dropdown first.
wpd.measurementModes.assignDefaultAxes = function(measurement) {
    const plotData = wpd.appData.getPlotData();
    let axesColl = wpd.appData.getFileManager().filterToCurrentFileAxes(plotData.getAxesColl());
    if (wpd.appData.isMultipage()) {
        axesColl = wpd.appData.getPageManager().filterToCurrentPageAxes(axesColl);
    }
    const pickLast = (cls) => {
        for (let i = axesColl.length - 1; i > -1; i--) {
            if (axesColl[i] instanceof cls) {
                return axesColl[i];
            }
        }
        return null;
    };
    const axes = pickLast(wpd.MapAxes) || pickLast(wpd.ImageAxes);
    if (axes != null) {
        plotData.setAxesForMeasurement(measurement, axes);
    }
};

wpd.measurement = (function() {
    var activeMode;

    function start(mode) {
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.resetData();
        mode.init();
        wpd.sidebar.show(mode.sidebarId);
        const connectionCount = mode.getData().connectionCount();
        if (connectionCount == 0) {
            wpd.graphicsWidget.setTool(new wpd.AddMeasurementTool(mode));
        } else {
            wpd.graphicsWidget.setTool(new wpd.AdjustMeasurementTool(mode));
        }
        wpd.graphicsWidget.setRepainter(new wpd.MeasurementRepainter(mode));
        wpd.graphicsWidget.forceHandlerRepaint();
        activeMode = mode;
    }

    function addItem() {
        wpd.graphicsWidget.setRepainter(new wpd.MeasurementRepainter(activeMode));
        wpd.graphicsWidget.setTool(new wpd.AddMeasurementTool(activeMode));
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function deleteItem() {
        wpd.graphicsWidget.setRepainter(new wpd.MeasurementRepainter(activeMode));
        wpd.graphicsWidget.setTool(new wpd.DeleteMeasurementTool(activeMode));
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function clearAll() {
        // Remove the points but keep the measurement itself (and the axes it
        // uses) so the user can carry on measuring. This used to delete the
        // measurement and close the sidebar, leaving no controls on screen.
        const ms = activeMode.getData();
        if (ms != null) {
            ms.clearAll();
        }
        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.setRepainter(new wpd.MeasurementRepainter(activeMode));
        wpd.graphicsWidget.setTool(new wpd.AddMeasurementTool(activeMode));
        wpd.graphicsWidget.forceHandlerRepaint();
    }

    function changeAxes(axIdx) {
        activeMode.changeAxes(parseInt(axIdx, 10));
    }

    return {
        start: start,
        addItem: addItem,
        deleteItem: deleteItem,
        clearAll: clearAll,
        changeAxes: changeAxes
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.PageManager = class {
    constructor() {
        this.handle = null;
        this.curPage = 0;
        this.minPage = 0;
        this.maxPage = 0;
        this.customLabelsByPage = {};
        this.rotationsByPage = {};
        this.axesByPage = {};
        this.datasetsByPage = {};
        this.measurementsByPage = {};
        this.$pageSelector = document.getElementById('image-page-nav-select');
        this.$pageRelabelInput = document.getElementById('image-page-relabel-input');
        this.$pageRelabelAllCheckbox = document.getElementById('image-page-relabel-all-checkbox');
        this.$pageRelabelSetButton = document.getElementById('image-page-relabel-set-button');
        this.$pageRelabelDeleteButton = document.getElementById('image-page-relabel-delete-button');
        this.$pageRelabelDeleteAllButton = document.getElementById('image-page-relabel-delete-all-button');
    }

    init(handle, skipInputRefresh) {
        this.handle = handle;
        this.curPage = 1;
        this.minPage = 1;
        this.maxPage = this.pageCount();
        if (!skipInputRefresh) {
            this._initializeInput();
        }

        return this;
    }

    _initializeInput() {
        const values = wpd.utils.integerRange(this.maxPage, this.minPage);
        const selected = this.curPage;
        this.getPageLabels().then(fileLabels => {
            let labels = [];

            // loop through page range
            values.forEach(page => {
                const index = page - 1;
                let label = page;
                // priority of page labels:
                //   1. custom page labels
                //   2. file page labels
                //   3. page number
                if (this.customLabelsByPage.hasOwnProperty(page)) {
                    label = this.customLabelsByPage[page] + ' (page ' + page + ' within file)';
                } else if (fileLabels !== null) {
                    label = fileLabels[index] + ' (page ' + page + ' within file)';
                }
                labels.push(label);
            }, this);

            this.$pageSelector.innerHTML = wpd.utils.createOptionsHTML(labels, values, selected);
        });
    }

    refreshInput() {
        this._initializeInput();
        this._resetRelabelPopup();
    }

    validateLabel(label) {
        if (label !== '') {
            this.$pageRelabelSetButton.disabled = false;
            if (wpd.utils.isInteger(label)) {
                this.$pageRelabelAllCheckbox.disabled = false;
                this.$pageRelabelAllCheckbox.parentElement.style = 'color: black;';
            } else {
                this.$pageRelabelAllCheckbox.checked = false;
                this.$pageRelabelAllCheckbox.disabled = true;
                this.$pageRelabelAllCheckbox.parentElement.style = 'color: lightgray;';
            }
        } else {
            this.$pageRelabelSetButton.disabled = true;
        }
    }

    _resetRelabelPopup() {
        this.$pageRelabelInput.value = '';
        this.$pageRelabelAllCheckbox.checked = false;
        this.$pageRelabelAllCheckbox.disabled = true;
        this.$pageRelabelAllCheckbox.parentElement.style = 'color: lightgray;';
        this.$pageRelabelSetButton.disabled = true;
        if (Object.keys(this.customLabelsByPage).length) {
            this.$pageRelabelDeleteAllButton.disabled = false;
            if (this.customLabelsByPage.hasOwnProperty(this.curPage)) {
                this.$pageRelabelDeleteButton.disabled = false;
            } else {
                this.$pageRelabelDeleteButton.disabled = true;
            }
        } else {
            this.$pageRelabelDeleteButton.disabled = true;
            this.$pageRelabelDeleteAllButton.disabled = true;
        }
    }

    setLabel() {
        const newLabel = this.$pageRelabelInput.value;
        if (newLabel !== '') {
            if (this.$pageRelabelAllCheckbox.checked) {
                const pages = wpd.utils.integerRange(this.maxPage, this.minPage);
                const delta = newLabel - this.curPage;
                pages.forEach(page => this.customLabelsByPage[page] = page + delta, this);
            } else {
                this.customLabelsByPage[this.curPage] = newLabel;
            }
            this._initializeInput();
            wpd.popup.close('image-page-relabel-popup');
            this._resetRelabelPopup();
        }
    }

    deleteLabel(all) {
        if (all) {
            this.customLabelsByPage = {};
        } else {
            delete this.customLabelsByPage[this.curPage];
        }
        this._initializeInput();
        wpd.popup.close('image-page-relabel-popup');
        this._resetRelabelPopup();
    }

    setRotation(rotation) {
        this.rotationsByPage[this.curPage] = rotation;
    }

    getRotation() {
        return this.rotationsByPage[this.curPage] ?? 0;
    }

    get() {
        return this.handle;
    }

    getPage() {}

    pageCount() {
        return 0;
    }

    getPageLabels() {
        return new Promise(resolve => resolve(null));
    }

    currentPage() {
        return this.curPage;
    }

    previous() {
        this.switch(this.curPage - 1);
    }

    next() {
        this.switch(this.curPage + 1);
    }

    switch (pageNumber = 1) {
        wpd.busyNote.show();

        const parsedPageNumber = parseInt(pageNumber, 10);

        if (!this._validatePageNumber(parsedPageNumber)) {
            wpd.busyNote.close();
            wpd.messagePopup.show('Error', 'Invalid page number.');
            return false;
        }

        this.curPage = parsedPageNumber;

        // udpate select value for calls from other controls
        this.$pageSelector.value = parsedPageNumber;

        this.renderPage(parsedPageNumber);
        this._resetRelabelPopup();
    }

    _validatePageNumber(pageNumber) {
        return pageNumber >= this.minPage && pageNumber <= this.maxPage;
    }

    _pageRenderer(page, resolve, reject) {
        // implementation specific
    }

    renderPage(pageNumber) {
        return new Promise((resolve, reject) => {
            this.getPage(pageNumber).then(page => {
                this._pageRenderer(page, resolve, reject);
            });
        });
    }

    _getCurrentPageObjects(collection) {
        if (collection[this.curPage]) {
            return collection[this.curPage];
        }
        return [];
    }

    getCurrentPageAxes() {
        return this._getCurrentPageObjects(this.axesByPage);
    }

    getCurrentPageDatasets() {
        return this._getCurrentPageObjects(this.datasetsByPage);
    }

    addAxesToCurrentPage(axes) {
        wpd.utils.addToCollection(this.axesByPage, this.curPage, axes);
    }

    addDatasetsToCurrentPage(dataset) {
        wpd.utils.addToCollection(this.datasetsByPage, this.curPage, dataset);
    }

    addMeasurementsToCurrentPage(measurements) {
        wpd.utils.addToCollection(this.measurementsByPage, this.curPage, measurements);
    }

    deleteAxesFromCurrentPage(axes) {
        wpd.utils.deleteFromCollection(this.axesByPage, this.curPage, axes);
    }

    deleteDatasetsFromCurrentPage(datasets) {
        wpd.utils.deleteFromCollection(this.datasetsByPage, this.curPage, datasets);
    }

    deleteMeasurementsFromCurrentPage(measurements) {
        wpd.utils.deleteFromCollection(this.measurementsByPage, this.curPage, measurements);
    }

    getAxesNameMap() {
        return wpd.utils.invertObject(this.axesByPage);
    }

    getDatasetNameMap() {
        return wpd.utils.invertObject(this.datasetsByPage);
    }

    filterToCurrentPageAxes(axes) {
        return wpd.utils.filterCollection(this.axesByPage, this.curPage, axes);
    }

    filterToCurrentPageDatasets(datasets) {
        return wpd.utils.filterCollection(this.datasetsByPage, this.curPage, datasets);
    }

    filterToCurrentPageMeasurements(measurements) {
        return wpd.utils.filterCollection(this.measurementsByPage, this.curPage, measurements);
    }

    getMeasurementPageMap() {
        return this.measurementsByPage;
    }

    getPageLabelMap() {
        return this.customLabelsByPage;
    }

    getRotationMap() {
        return this.rotationsByPage;
    }

    loadPageData(data) {
        this.axesByPage = data.axes || {};
        this.datasetsByPage = data.datasets || {};
        this.measurementsByPage = data.measurements || {};
        this.customLabelsByPage = data.pageLabels || {};
        this.rotationsByPage = data.rotations || {};

        // set graphics widget rotation if the loaded page has rotation data
        if (Object.keys(this.rotationsByPage).length) {
            wpd.graphicsWidget.setRotation(this.getRotation());
            wpd.graphicsWidget.rotateAndResize();
        }
    }
};

wpd.PDFManager = class extends wpd.PageManager {
    getPage(pageNumber) {
        return this.handle.getPage(pageNumber);
    }

    getPageLabels() {
        return this.handle.getPageLabels();
    }

    pageCount() {
        return this.handle.numPages;
    }

    _pageRenderer(page, resolve, reject) {
        const self = this;
        let scale = 3;
        let viewport = page.getViewport({
            scale: scale
        });
        let $canvas = document.createElement('canvas');
        let ctx = $canvas.getContext('2d');
        $canvas.width = viewport.width;
        $canvas.height = viewport.height;
        page.render({
                canvasContext: ctx,
                viewport: viewport
            })
            .promise.then(
                function() {
                    let url = $canvas.toDataURL();
                    wpd.imageManager.loadFromURL(url, true).then(() => {
                        wpd.graphicsWidget.setRotation(self.getRotation());
                        wpd.graphicsWidget.rotateAndResize();
                        resolve();
                    });
                },
                function(err) {
                    console.log(err);
                    wpd.busyNote.close();
                    reject(err);
                });
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.UndoManager = class {
    constructor() {
        this._actions = [];
        this._actionIndex = 0;
    }

    canUndo() {
        return this._actionIndex > 0 && this._actions.length >= this._actionIndex;
    }

    undo() {
        if (!this.canUndo()) {
            return;
        }
        this._actionIndex--;
        let action = this._actions[this._actionIndex];
        action.undo();
        this.updateUI();
    }

    canRedo() {
        return this._actions.length > this._actionIndex;
    }

    redo() {
        if (!this.canRedo()) {
            return;
        }
        let action = this._actions[this._actionIndex];
        action.execute();
        this._actionIndex++;
        this.updateUI();
    }

    reapply() {
        if (!this.canUndo()) {
            return;
        }
        for (let i = 0; i < this._actionIndex; i++) {
            let action = this._actions[i];
            action.execute();
        }
        this.updateUI();
    }

    insertAction(action) {
        if (!(action instanceof wpd.ReversibleAction)) {
            console.error("action must be a wpd.ReversibleAction!");
            return;
        }
        if (this.canRedo()) {
            // drop all possible future actions
            this._actions.length = this._actionIndex;
        }
        this._actions.push(action);
        this._actionIndex++;
        this.updateUI();
    }

    clear() {
        this._actions = [];
        this._actionIndex = 0;
        this.updateUI();
    }

    updateUI() {
        // enable/disable undo and redo buttons
        const $undo = document.getElementById("image-editing-undo");
        const $redo = document.getElementById("image-editing-redo");

        if (this.canUndo()) {
            $undo.disabled = false;
        } else {
            $undo.disabled = true;
        }

        if (this.canRedo()) {
            $redo.disabled = false;
        } else {
            $redo.disabled = true;
        }
    }
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.utils = (function() {
    function toggleElementsDisplay(elements, hide) {
        for (const $el of elements) $el.hidden = hide;
    }

    function addToCollection(collection, key, objects) {
        if (!collection[key]) {
            collection[key] = [];
        }
        Array.prototype.push.apply(collection[key], objects);
    }

    function deleteFromCollection(collection, key, objects) {
        if (!collection[key]) return;
        objects.forEach(object => {
            const index = collection[key].indexOf(object);
            if (index > -1) {
                collection[key].splice(index, 1);
            }
        });
    }

    function invertObject(object) {
        let map = {};
        Object.entries(object).forEach(([index, collection]) => {
            collection.forEach(item => map[item.name] = parseInt(index, 10));
        });
        return map;
    }

    function filterCollection(collection, key, objects) {
        let filtered = [];
        if (collection[key]) {
            filtered = objects.filter(object => {
                return collection[key].indexOf(object) > -1;
            });
        }
        return filtered;
    }

    function findKey(collection, object) {
        for (const key in collection) {
            if (collection[key].indexOf(object) > -1) {
                return parseInt(key, 10);
            }
        }
    }

    function createOptionsHTML(labels, values, selectedValue) {
        if (labels.length !== values.length) {
            console.error('labels and values length mismatch');
        }

        let optionsHTML = '';
        for (let i = 0; i < labels.length; i++) {
            optionsHTML += '<option value="' + escapeHTML(values[i]) + '"';
            if (values[i] === selectedValue) optionsHTML += ' selected';
            optionsHTML += '>' + escapeHTML(labels[i]) + '</option>';
        }
        return optionsHTML;
    }

    // Escape text (e.g. a user-chosen dataset or axes name) before putting it
    // into HTML, so characters like < " & display as typed instead of
    // breaking the markup.
    function escapeHTML(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function integerRange(count, start = 0) {
        return Array.apply(null, Array(count)).map((_, i) => i + start);
    }

    function isInteger(value) {
        return /^-?[1-9]\d*$|^0$/.test(value);
    }

    function toSentenceCase(string) {
        return string.charAt(0).toUpperCase() + string.substr(1).toLowerCase();
    }

    return {
        addToCollection: addToCollection,
        createOptionsHTML: createOptionsHTML,
        escapeHTML: escapeHTML,
        deleteFromCollection: deleteFromCollection,
        filterCollection: filterCollection,
        findKey: findKey,
        integerRange: integerRange,
        invertObject: invertObject,
        isInteger: isInteger,
        toggleElementsDisplay: toggleElementsDisplay,
        toSentenceCase: toSentenceCase
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.args = (function() {
    // Simple argument parser
    // e.g.
    // if WPD is launched as http://localhost:8000/index.html?q=1
    // then getValue('q') should return '1'
    // and getValue('nonexistent') should return null
    function getValue(arg) {

        var searchString = window.location.search.substring(1),
            i, val,
            params = searchString.split("&");

        for (i = 0; i < params.length; i++) {
            val = params[i].split("=");
            if (val[0] === arg) {
                return unescape(val[1]);
            }
        }
        return null;
    }

    return {
        getValue: getValue
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.isOffline = function() {
    return wpd.browserInfo.isElectronBrowser();
};

wpd.isLocalhost = function() {
    return (
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1" ||
        window.location.hostname === "[::1]"
    );
};

wpd.CloudProject = class {
    constructor(projectId) {
        this.projectId = projectId;
        this.projectFileList = [];
    }

    setProjectName(projectName) {}

    setSerializedProject(projectData) {}

    addFile(fileName, fileData) {}

    upload() {
        // if there's no projectId, then upload everything
        // if there's a projectId, but no file id for some file, then upload new fileId else update existing file on the cloud
    }

    _fetchProjectFileList() {
        return new Promise((resolve, reject) => {
            fetch("/api/files?projectId=" + this.projectId, {
                method: "get",
                credentials: "include"
            }).then((response) => {
                if (response.ok) {
                    return response.json();
                } else {
                    throw new Error("Can not fetch project with ID " + this.projectId);
                }
            }).then((projectFileList) => {
                resolve(projectFileList);
            }).catch((err) => {
                reject(err);
            });
        });
    }

    _downloadFileByPath(filePath) {
        return new Promise((resolve, reject) => {
            fetch("/download/" + filePath, {
                credentials: "include"
            }).then(
                (res) => res.blob()
            ).then(
                (blob) => resolve(blob)
            ).catch(err => reject(err));
        });
    }

    _processFileList(fileList) {
        return new Promise((resolve, reject) => {
            if (fileList == null) {
                reject("This project is empty!");
            } else {
                let downloadedCount = 0;
                for (let fileItem of fileList) {
                    this._downloadFileByPath(fileItem.filePath).then((blob) => {
                        blob.name = fileItem.fileName;
                        this.projectFileList.push({
                            "fileName": fileItem.fileName,
                            "fileId": fileItem.fileId,
                            "filePath": fileItem.filePath,
                            "fileData": blob
                        });
                        downloadedCount++;
                        console.log(fileList);
                        if (downloadedCount == fileList.length) {
                            console.log(downloadedCount);
                            resolve(fileList);
                        }
                    }, (err) => reject(err));
                }
            }
        });
    }

    download() {
        return new Promise((resolve, reject) => {
            this._fetchProjectFileList(this.projectId).then(
                (fileList) => this._processFileList(fileList),
                (err) => reject(err)
            ).then((fileList) => {
                resolve(fileList);
            }, (err) => reject(err));

        });
    }

    getAllProjectImages() {
        let res = [];
        for (let item of this.projectFileList) {
            if (!item.fileName.includes("json")) {
                res.push(item.fileData);
            }
        }
        return res;
    }

    getProjectJSON() {
        return new Promise((resolve, reject) => {
            let found = false;
            for (let item of this.projectFileList) {
                if (item.fileName.includes("wpd.json")) {
                    found = true;
                    item.fileData.text().then((data) => {
                        let parsedData = JSON.parse(data);
                        resolve(parsedData);
                    }).catch(err => reject(err));
                }
            }
            if (!found) {
                reject("project json not found");
            }
        });
    }
};

wpd.CloudPreferences = class {};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Thin wrapper around the browser-native Compression Streams API
// (CompressionStream/DecompressionStream), used instead of a third-party
// gzip/deflate library. Every function degrades gracefully: callers check
// supportsGzip()/supportsDeflateRaw() up front and fall back to storing data
// uncompressed on browsers that lack the API (Safari < 16.4, Firefox < 113).
var wpd = wpd || {};

wpd.compression = (function() {

    var deflateRawSupported = null;
    var gzipSupported = null;

    function formatIsSupported(format) {
        if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') {
            return false;
        }
        try {
            // Constructing (without using) a stream is enough to detect
            // whether the browser recognizes the format string.
            new CompressionStream(format);
            return true;
        } catch (e) {
            return false;
        }
    }

    function supportsDeflateRaw() {
        if (deflateRawSupported == null) {
            deflateRawSupported = formatIsSupported('deflate-raw');
        }
        return deflateRawSupported;
    }

    function supportsGzip() {
        if (gzipSupported == null) {
            gzipSupported = formatIsSupported('gzip');
        }
        return gzipSupported;
    }

    function concatUint8Arrays(chunks) {
        var total = 0;
        for (var i = 0; i < chunks.length; i++) {
            total += chunks[i].length;
        }
        var out = new Uint8Array(total);
        var offset = 0;
        for (i = 0; i < chunks.length; i++) {
            out.set(chunks[i], offset);
            offset += chunks[i].length;
        }
        return out;
    }

    async function runStream(streamCtor, format, bytes) {
        var stream = new streamCtor(format);
        var writer = stream.writable.getWriter();
        writer.write(bytes);
        writer.close();

        var reader = stream.readable.getReader();
        var chunks = [];
        while (true) {
            var result = await reader.read();
            if (result.done) {
                break;
            }
            chunks.push(result.value);
        }
        return concatUint8Arrays(chunks);
    }

    function gzip(bytes) {
        return runStream(CompressionStream, 'gzip', bytes);
    }

    function gunzip(bytes) {
        return runStream(DecompressionStream, 'gzip', bytes);
    }

    function deflateRaw(bytes) {
        return runStream(CompressionStream, 'deflate-raw', bytes);
    }

    function inflateRaw(bytes) {
        return runStream(DecompressionStream, 'deflate-raw', bytes);
    }

    // gzip files/streams always start with this 2-byte magic number.
    function isGzip(bytes) {
        return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    }

    return {
        supportsDeflateRaw: supportsDeflateRaw,
        supportsGzip: supportsGzip,
        gzip: gzip,
        gunzip: gunzip,
        deflateRaw: deflateRaw,
        inflateRaw: inflateRaw,
        isGzip: isGzip
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.dataExport = (function() {
    const controlPrefix = 'export-all-number-format';

    function show() {
        // same formatting settings as View Data, remembered between sessions
        wpd.numberFormat.writeControls(controlPrefix, wpd.numberFormat.loadSettings());
        wpd.popup.show('export-all-data-popup');
    }

    function readFormatSettings() {
        const settings = wpd.numberFormat.resolveConflicts(
            wpd.numberFormat.readControls(controlPrefix));
        wpd.numberFormat.saveSettings(settings);
        return settings;
    }

    // One table per dataset that has axes: {name, headers, rows}. Uses the
    // same data provider as View Data, so point groups (Tuple/Group columns),
    // metadata and overrides are included. Date columns are formatted using
    // the axes' date format; numbers are left as numbers.
    function getDatasetTables() {
        const plotData = wpd.appData.getPlotData();
        const dsColl = plotData.getDatasets();
        const dataProvider = wpd.plotDataProvider;
        const tables = [];

        for (let i = 0; i < dsColl.length; i++) {
            if (plotData.getAxesForDataset(dsColl[i]) == null) {
                continue;
            }
            dataProvider.setDataSource(dsColl[i]);
            const data = dataProvider.getData();
            const rows = data.rawData.map(row => row.map((value, coli) =>
                (data.fieldDateFormat[coli] != null && value != null) ?
                wpd.dateConverter.formatDateNumber(value, data.fieldDateFormat[coli]) : value));
            tables.push({
                name: dsColl[i].name,
                headers: data.fields,
                rows: rows
            });
        }

        return tables;
    }

    // Tables rounded per the digits/style setting (numbers stay numbers),
    // for the .mat/.xlsx/.py exporters.
    function roundTables(tables, settings) {
        const digits = parseInt(settings.digits, 10);
        return tables.map(table => ({
            name: table.name,
            headers: table.headers,
            rows: table.rows.map(row => row.map(value =>
                wpd.numberFormat.roundNumber(value, settings.style, digits)))
        }));
    }

    // Datasets side by side. The first header row repeats the dataset name
    // over each of its columns (so e.g. pandas can read both rows as a
    // MultiIndex), the second row has the column names.
    function makeCSV(tables, settings) {
        const nameRow = [];
        const headerRow = [];
        let rowCount = 0;
        tables.forEach(table => {
            table.headers.forEach(header => {
                nameRow.push(table.name);
                headerRow.push(header);
            });
            rowCount = Math.max(rowCount, table.rows.length);
        });

        const lines = [
            wpd.numberFormat.formatRow(nameRow, settings),
            wpd.numberFormat.formatRow(headerRow, settings)
        ];
        for (let rowi = 0; rowi < rowCount; rowi++) {
            let values = [];
            tables.forEach(table => {
                const row = table.rows[rowi] || [];
                for (let coli = 0; coli < table.headers.length; coli++) {
                    values.push(row[coli]);
                }
            });
            lines.push(wpd.numberFormat.formatRow(values, settings));
        }
        return lines.join('\n') + '\n';
    }

    function download() {
        const format = document.getElementById('export-all-data-format').value;
        const settings = readFormatSettings();
        wpd.popup.close('export-all-data-popup');

        const tables = getDatasetTables();
        if (tables.length === 0) {
            wpd.messagePopup.show(wpd.gettext('no-datasets-to-export-error'),
                wpd.gettext('no-datasets-to-export'));
            return;
        }

        if (format === 'csv') {
            wpd.download.csv(makeCSV(tables, settings), "wpd_datasets.csv");
            return;
        }
        wpd.tableExport.download(format, roundTables(tables, settings), 'wpd_datasets');
    }

    function generateCSV() {
        document.getElementById('export-all-data-format').value = 'csv';
        download();
    }

    function exportToPlotly() {
        wpd.popup.close('export-all-data-popup');

        // loop over all datasets
        var plotData = wpd.appData.getPlotData(),
            dsColl = plotData.getDatasets(),
            i, coli, rowi,
            dataProvider = wpd.plotDataProvider,
            pdata, plotlyData = {
                "data": []
            },
            colName;

        if (dsColl == null || dsColl.length === 0) {
            // axes is not aligned, show an error message?
            wpd.messagePopup.show(wpd.gettext('no-datasets-to-export-error'),
                wpd.gettext('no-datasets-to-export'));
            return;
        }

        for (i = 0; i < dsColl.length; i++) {
            dataProvider.setDataSource(dsColl[i]);
            pdata = dataProvider.getData();
            plotlyData.data[i] = {};

            // loop over columns
            for (coli = 0; coli < 2; coli++) {
                colName = (coli === 0) ? 'x' : 'y';
                plotlyData.data[i][colName] = [];
                for (rowi = 0; rowi < pdata.rawData.length; rowi++) {
                    if (pdata.fieldDateFormat[coli] != null) {
                        plotlyData.data[i][colName][rowi] = wpd.dateConverter.formatDateNumber(
                            pdata.rawData[rowi][coli], "yyyy-mm-dd hh:ii:ss");
                    } else {
                        plotlyData.data[i][colName][rowi] = pdata.rawData[rowi][coli];
                    }
                }
            }
        }

        wpd.plotly.send(plotlyData);
    }

    return {
        show: show,
        generateCSV: generateCSV,
        makeCSV: makeCSV,
        exportToPlotly: exportToPlotly,
        download: download,
        getDatasetTables: getDatasetTables
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.download = (function() {

    function textFile(data, filename) {
        let $downloadElem = document.createElement('a');
        $downloadElem.href = URL.createObjectURL(new Blob([data]), {
            type: "text/plain"
        });
        $downloadElem.download = stripIllegalCharacters(filename);
        $downloadElem.style.display = "none";
        document.body.appendChild($downloadElem);
        $downloadElem.click();
        document.body.removeChild($downloadElem);
    }

    function json(jsonData, filename) {
        if (filename == null) {
            filename = 'wpd_plot_data.json';
        }
        textFile(jsonData, filename);
    }

    function csv(csvData, filename) {
        if (filename == null) {
            filename = 'data.csv';
        }
        textFile(csvData, filename);
    }

    // Binary-safe download, e.g. for a Uint8Array produced by matWriter/xlsxWriter.
    function file(data, filename, mimeType) {
        let $downloadElem = document.createElement('a');
        $downloadElem.href = URL.createObjectURL(new Blob([data], {
            type: mimeType || "application/octet-stream"
        }));
        $downloadElem.download = stripIllegalCharacters(filename);
        $downloadElem.style.display = "none";
        document.body.appendChild($downloadElem);
        $downloadElem.click();
        document.body.removeChild($downloadElem);
    }

    function stripIllegalCharacters(filename) {
        // keep letters and digits from any script (e.g. "grün", "数据")
        return filename.replace(/[^\p{L}\p{N}+\.\-_\s]/gu, "_");
    }

    return {
        json: json,
        csv: csv,
        file: file
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.events = (function() {
    let _registeredEvents = {};

    // polyfill for IE9+
    if (typeof window.CustomEvent !== "function") {
        window.CustomEvent = function(event, params) {
            params = params || {
                bubbles: false,
                cancelable: false,
                detail: null
            };

            var evt = document.createEvent("CustomEvent");
            evt.initCustomEvent(event, params.bubbles, params.cancelable, params.detail);

            return evt;
        };
    }

    function dispatch(type, payload) {
        // only dispatch events if registered
        if (_isRegisteredEvent(type)) {
            window.dispatchEvent(new CustomEvent(type, {
                detail: payload
            }));
        }
    }

    function addListener(type, handler) {
        // only the payload ("detail") really matters here
        const func = (ev) => {
            handler(ev.detail);
        };

        window.addEventListener(type, func);

        _registerEvent(type, func);

        return func;
    }

    function removeListener(type, handler) {
        // note: to remove the listener, pass in the
        // handler returned by addListener
        window.removeEventListener(type, handler);

        _unregisterEvent(type, handler);
    }

    function removeAllListeners(type) {
        const removeListenersForType = (key) => {
            while (_registeredEvents[key]) {
                removeListener(key, _registeredEvents[key][0]);
            }
        };

        if (type) {
            if (_isRegisteredEvent(type)) {
                removeListenersForType(type);
            }
        } else {
            for (const registeredType in _registeredEvents) {
                removeListenersForType(registeredType);
            }
        }
    }

    function _isRegisteredEvent(type) {
        return _registeredEvents[type] && _registeredEvents[type].length > 0;
    }

    function _registerEvent(type, handler) {
        if (_registeredEvents[type]) {
            _registeredEvents[type].push(handler);
        } else {
            _registeredEvents[type] = [handler];
        }
    }

    function _unregisterEvent(type, handler) {
        if (_isRegisteredEvent(type)) {
            if (handler) {
                const index = _registeredEvents[type].indexOf(handler);

                if (index >= 0) {
                    _registeredEvents[type].splice(index, 1);
                }

                // delete key if there are no handlers registered
                if (_registeredEvents[type].length === 0) {
                    delete _registeredEvents[type];
                }
            } else {
                // unregister all handlers
                delete _registeredEvents[type];
            }
        } else {
            // no type specified; unregister everything
            _registeredEvents = {};
        }
    }

    function getRegisteredEvents() {
        return _registeredEvents;
    }

    return {
        dispatch: dispatch,
        addListener: addListener,
        removeListener: removeListener,
        removeAllListeners: removeAllListeners,
        getRegisteredEvents: getRegisteredEvents
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.log = function() {
    // Capture some basic info that helps WPD development.
    // Never capture anything about the data here!

    // if we're running inside electron, then skip
    if (wpd.browserInfo.isElectronBrowser() || wpd.isLocalhost()) {
        return;
    }

    // if server has disabled logging, then skip
    fetch("/api/analytics").then(function(response) {
        return response.text();
    }).then(function(text) {
        if (text == "true") {
            // logging is enabled
            let data = {};
            data["screen-size"] = window.screen.width + "x" + window.screen.height;
            data["document-location"] = document.location.href;
            data["document-referrer"] = document.referrer;
            data["platform"] = window.navigator.platform;
            data["userAgent"] = window.navigator.userAgent;
            data["language"] = window.navigator.language;
            fetch("/api/analytics", {
                method: 'post',
                headers: {
                    'Accept': 'application/json, text/plain, */*',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(data)
            });
        }
    });
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Builds an uncompressed MAT-file (Level 5, MATLAB 5.0), the binary format
// read by `load()` in MATLAB/Octave and `scipy.io.loadmat` in Python. Each
// exported table becomes one workspace variable: a 2-D cell array whose
// first row holds the column headers, so mixed numeric/text columns (e.g.
// dates or bar labels) round-trip without loss.
//
// Reference: MathWorks "MAT-File Format" (Level 5), R2020a.
var wpd = wpd || {};

wpd.matWriter = (function() {

    var MI_INT8 = 1;
    var MI_INT32 = 5;
    var MI_UINT16 = 4;
    var MI_UINT32 = 6;
    var MI_DOUBLE = 9;
    var MI_MATRIX = 14;

    var MX_CELL_CLASS = 1;
    var MX_DOUBLE_CLASS = 6;
    var MX_CHAR_CLASS = 4;

    function ByteWriter() {
        this.chunks = [];
        this.length = 0;
    }
    ByteWriter.prototype.pushBytes = function(bytes) {
        this.chunks.push(bytes);
        this.length += bytes.length;
    };
    ByteWriter.prototype.toUint8Array = function() {
        var out = new Uint8Array(this.length);
        var offset = 0;
        for (var i = 0; i < this.chunks.length; i++) {
            out.set(this.chunks[i], offset);
            offset += this.chunks[i].length;
        }
        return out;
    };

    function uint32LE(val) {
        return new Uint8Array([val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) &
            0xff
        ]);
    }

    function int32ArrayLE(values) {
        var out = new Uint8Array(values.length * 4);
        var view = new DataView(out.buffer);
        for (var i = 0; i < values.length; i++) {
            view.setInt32(i * 4, values[i], true);
        }
        return out;
    }

    function doubleLE(val) {
        var buf = new ArrayBuffer(8);
        new DataView(buf).setFloat64(0, val, true);
        return new Uint8Array(buf);
    }

    function uint16ArrayLE(codes) {
        var out = new Uint8Array(codes.length * 2);
        var view = new DataView(out.buffer);
        for (var i = 0; i < codes.length; i++) {
            view.setUint16(i * 2, codes[i], true);
        }
        return out;
    }

    function concatBytes(arrays) {
        var total = 0;
        for (var i = 0; i < arrays.length; i++) {
            total += arrays[i].length;
        }
        var out = new Uint8Array(total);
        var offset = 0;
        for (i = 0; i < arrays.length; i++) {
            out.set(arrays[i], offset);
            offset += arrays[i].length;
        }
        return out;
    }

    // Tag (8 bytes: data type + byte count) followed by the data, padded so
    // the data length is a multiple of 8 bytes.
    function writeElement(dataType, payload) {
        var padLen = (8 - (payload.length % 8)) % 8;
        return concatBytes([uint32LE(dataType), uint32LE(payload.length), payload, new Uint8Array(
            padLen)]);
    }

    function buildArrayFlagsElement(mxClass) {
        var flags = new Uint8Array([mxClass, 0, 0, 0, 0, 0, 0, 0]);
        return writeElement(MI_UINT32, flags);
    }

    function buildDimensionsElement(dims) {
        return writeElement(MI_INT32, int32ArrayLE(dims));
    }

    function buildNameElement(name) {
        var bytes = new Uint8Array(name.length);
        for (var i = 0; i < name.length; i++) {
            bytes[i] = name.charCodeAt(i) & 0xff;
        }
        return writeElement(MI_INT8, bytes);
    }

    function buildMatrixElement(name, mxClass, dims, dataElements) {
        var payload = concatBytes([
            buildArrayFlagsElement(mxClass),
            buildDimensionsElement(dims),
            buildNameElement(name)
        ].concat(dataElements));
        return writeElement(MI_MATRIX, payload);
    }

    function buildDoubleScalar(value) {
        var dataEl = writeElement(MI_DOUBLE, doubleLE(value));
        return buildMatrixElement('', MX_DOUBLE_CLASS, [1, 1], [dataEl]);
    }

    function buildCharRow(str) {
        str = str == null ? '' : String(str);
        var codes = [];
        for (var i = 0; i < str.length; i++) {
            codes.push(str.charCodeAt(i));
        }
        var dims = codes.length === 0 ? [0, 0] : [1, codes.length];
        var dataEl = writeElement(MI_UINT16, uint16ArrayLE(codes));
        return buildMatrixElement('', MX_CHAR_CLASS, dims, [dataEl]);
    }

    function buildCellValue(value) {
        if (typeof value === 'number') {
            return buildDoubleScalar(value);
        }
        return buildCharRow(value);
    }

    // MATLAB variable names: start with a letter, then letters/digits/underscores,
    // max 63 characters (namelengthmax), unique per file.
    function sanitizeVarName(name, usedNames) {
        var cleaned = String(name || 'table').replace(/[^A-Za-z0-9_]/g, '_');
        if (!/^[A-Za-z]/.test(cleaned)) {
            cleaned = 'v_' + cleaned;
        }
        cleaned = cleaned.substring(0, 63);

        var base = cleaned;
        var candidate = cleaned;
        var suffix = 1;
        while (usedNames.hasOwnProperty(candidate)) {
            var suffixStr = '_' + suffix;
            candidate = base.substring(0, 63 - suffixStr.length) + suffixStr;
            suffix++;
        }
        usedNames[candidate] = true;
        return candidate;
    }

    // tables: [{ name: string, headers: [string,...], rows: [[value,...],...] }, ...]
    // Each table becomes one workspace variable: a (rows+1) x cols cell
    // array with the header names in row 1.
    function build(tables) {
        var usedNames = {};
        var writer = new ByteWriter();

        // 128-byte header
        var descriptor = 'MATLAB 5.0 MAT-file, Created by WebPlotDigitizer (automeris.io)';
        var headerText = new Uint8Array(116);
        for (var i = 0; i < Math.min(descriptor.length, 116); i++) {
            headerText[i] = descriptor.charCodeAt(i);
        }
        for (i = descriptor.length; i < 116; i++) {
            headerText[i] = 0x20; // space-pad
        }
        writer.pushBytes(headerText);
        writer.pushBytes(new Uint8Array(8)); // subsystem-specific data (unused)
        writer.pushBytes(new Uint8Array([0x00, 0x01])); // version 0x0100
        writer.pushBytes(new Uint8Array([0x49, 0x4d])); // endian indicator: "IM" marks little-endian

        tables.forEach(function(table) {
            var varName = sanitizeVarName(table.name, usedNames);
            var numRows = table.rows.length + 1;
            var numCols = table.headers.length;

            // Column-major cell contents: row 0 is the header row.
            var cells = [];
            for (var c = 0; c < numCols; c++) {
                for (var r = 0; r < numRows; r++) {
                    var value = (r === 0) ? table.headers[c] : table.rows[r - 1][c];
                    cells.push(buildCellValue(value));
                }
            }

            writer.pushBytes(buildMatrixElement(varName, MX_CELL_CLASS, [numRows, numCols],
                cells));
        });

        return writer.toUint8Array();
    }

    return {
        build: build
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.plotly = (function() {
    function send(dataObject) {
        var formContainer = document.createElement('div'),
            formElement = document.createElement('form'),
            formData = document.createElement('textarea'),
            jsonString;

        formElement.setAttribute('method', 'post');
        formElement.setAttribute('action', 'https://chart-studio.plotly.com/external');
        formElement.setAttribute('target', '_blank');

        formData.setAttribute('name', 'data');
        formData.setAttribute('id', 'data');

        formElement.appendChild(formData);
        formContainer.appendChild(formElement);
        document.body.appendChild(formContainer);
        formContainer.style.display = 'none';

        jsonString = JSON.stringify(dataObject);

        formData.innerHTML = jsonString;
        formElement.submit();
        document.body.removeChild(formContainer);
    }

    return {
        send: send
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.showPrefs = function() {
    wpd.popup.show('user-prefs-dialog');

    // fetch prefs from the server
    fetch("/api/prefs").then(r => r.json()).then(body => {
        document.getElementById('user-prefs-language').value = body["language"];
    }).catch(e => {
        document.getElementById('user-prefs-language').value = "english";
    });
};

wpd.cancelPrefs = function() {
    wpd.popup.close('user-prefs-dialog');
};

wpd.savePrefs = function() {
    const data = {
        "language": document.getElementById('user-prefs-language').value
    };
    console.log(data);
    fetch("/api/prefs", {
        method: "post",
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(data)
    });
    wpd.popup.close('user-prefs-dialog');
};
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.saveResume = (function() {

    let gcloudProject = null;

    function save() {
        wpd.popup.show('export-json-window');
        wpd.serverProjects.updateSaveOptions();
    }

    function load() {
        wpd.popup.show('import-json-window');
    }

    function resumeFromJSON(json_data) {
        const plotData = wpd.appData.getPlotData();
        const metadata = plotData.deserialize(json_data);
        _loadMetadata(metadata);
        wpd.tree.refresh();
    }

    function generateJSON() {
        const plotData = wpd.appData.getPlotData();
        const metadata = wpd.appData.getFileManager().getMetadata();
        return JSON.stringify(plotData.serialize(metadata));
    }

    function _loadMetadata(metadata) {
        let data = {};
        if (metadata && Object.keys(metadata).length !== 0) {
            data = metadata;
        }
        wpd.appData.getFileManager().loadMetadata(data);
    }

    function stripIllegalCharacters(filename) {
        // keep letters and digits from any script; folder separators are
        // handled separately by normalizeProjectPath()
        return String(filename).replace(/[^\p{L}\p{N}+\.\-_\s]/gu, "_");
    }

    // Sanitize a project name typed in the save dialog. It may contain folders
    // ("00_Inbox/VADBP69S/图5" or the same with backslashes); no extension is
    // returned. Both / and \ are accepted and normalized to /.
    function normalizeProjectPath(value) {
        const raw = String(value == null ? '' : value).trim().replace(/\\/g, '/');
        if (!raw) {
            return '';
        }
        const withoutExt = raw.replace(/\.(tar\.gz|tgz|tar|json)$/i, '');
        const parts = [];
        for (let part of withoutExt.split('/')) {
            part = part.replace(/[^\p{L}\p{N}_ .+()\-]/gu, '_').trim();
            part = part.replace(/^[. ]+|[. ]+$/g, '');
            if (part && part !== '.' && part !== '..') {
                parts.push(part);
            }
        }
        return parts.join('/');
    }

    function downloadJSON() {
        // get project name
        let projectName = normalizeProjectPath(
            document.getElementById("project-name-input").value
        ).split('/').join('_') || 'wpd_project';
        projectName += ".json";

        wpd.download.json(generateJSON(), projectName);
        wpd.popup.close('export-json-window');
    }

    // The project file of the current work: {bytes, fileName, mimeType}. It is a
    // gzip-compressed .tar.gz, or a plain .tar in older browsers without the
    // Compression Streams API (readProjectFile() accepts both).
    async function buildProjectFile(projectName) {
        const json = generateJSON();
        const imageFiles = await wpd.graphicsWidget.getImageFiles();
        const imageFileNames = imageFiles.map(file => file.name);
        // The tar's internal top-level folder is always a single folder name;
        // the project path (which may include folders) is only the file name.
        const folderName = String(projectName || 'wpd_project').split('/').filter(Boolean).pop() ||
            'wpd_project';

        // projectInfo
        let projectInfo =
            JSON.stringify({
                'version': [4, 0],
                'json': 'wpd.json',
                'images': imageFileNames
            });

        // generate project file
        let tarWriter = new tarball.TarWriter();
        tarWriter.addFolder(folderName + '/');
        tarWriter.addTextFile(folderName + '/info.json', projectInfo);
        tarWriter.addTextFile(folderName + '/wpd.json', json);
        for (let i = 0; i < imageFiles.length; i++) {
            tarWriter.addFile(folderName + '/' + imageFileNames[i], imageFiles[i]);
        }
        const tarBytes = await tarWriter.write();

        if (wpd.compression.supportsGzip()) {
            return {
                bytes: await wpd.compression.gzip(tarBytes),
                fileName: projectName + '.tar.gz',
                mimeType: 'application/gzip'
            };
        }
        return {
            bytes: tarBytes,
            fileName: projectName + '.tar',
            mimeType: 'application/x-tar'
        };
    }

    function getProjectName() {
        return normalizeProjectPath(document.getElementById('project-name-input').value) ||
            'wpd_project';
    }

    async function downloadProject() {
        const projectName = getProjectName();
        // A browser download cannot create folders: use the last name only.
        const downloadName = projectName.split('/').filter(Boolean).pop() || 'wpd_project';

        // get images, write everything to a tar(.gz), and initiate download
        wpd.busyNote.show();
        wpd.popup.close('export-json-window');
        try {
            const project = await buildProjectFile(downloadName);
            wpd.download.file(project.bytes, project.fileName, project.mimeType);
        } finally {
            wpd.busyNote.close();
        }
    }

    // Load a JSON-only project onto the images already open. Resolves once it
    // is loaded; `quiet` skips the "loaded" message.
    async function readJSONFileOnly(jsonFile, quiet, fromServer) {
        const json_data = JSON.parse(await jsonFile.text());
        resumeFromJSON(json_data);

        wpd.graphicsWidget.resetData();
        wpd.graphicsWidget.removeTool();
        wpd.graphicsWidget.removeRepainter();
        wpd.tree.refresh();
        if (!quiet) {
            wpd.messagePopup.show(wpd.gettext('import-json'), wpd.gettext("json-data-loaded"));
        }
        afterProjectLoaded();
        if (!fromServer && wpd.serverProjects && wpd.serverProjects.setLocalProject) {
            wpd.serverProjects.setLocalProject(jsonFile.name);
        }
    }

    function _readFileAsArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const fileReader = new FileReader();
            fileReader.onload = () => resolve(fileReader.result);
            fileReader.onerror = () => reject(fileReader.error);
            fileReader.readAsArrayBuffer(file);
        });
    }

    // Load a project file (.tar or .tar.gz). Resolves to true once the project
    // is loaded, false if the file isn't a project; `quiet` skips the "loaded"
    // message.
    async function readProjectFile(file, quiet, fromServer) {
        wpd.busyNote.show();
        let fileInfo, tarReader;
        try {
            let bytes = new Uint8Array(await _readFileAsArrayBuffer(file));

            // Accept both a plain .tar (older exports, or browsers without
            // the Compression Streams API) and a gzip-compressed .tar.gz,
            // sniffed by magic number rather than trusting file.name/type.
            if (wpd.compression.isGzip(bytes)) {
                if (!wpd.compression.supportsGzip()) {
                    wpd.messagePopup.show(wpd.gettext('invalid-project'),
                        wpd.gettext('invalid-project-msg'));
                    return false;
                }
                bytes = await wpd.compression.gunzip(bytes);
            }

            tarReader = new tarball.TarReader();
            fileInfo = tarReader.readArrayBuffer(bytes.buffer);
        } catch (err) {
            console.log(err);
            wpd.messagePopup.show(wpd.gettext('invalid-project'), wpd.gettext('invalid-project-msg'));
            return false;
        } finally {
            wpd.busyNote.close();
        }

        const infoIndex = fileInfo.findIndex(info => info.name.endsWith('/info.json'));
        if (infoIndex >= 0) {
            const projectName = fileInfo[infoIndex].name.replace('/info.json', '');

            let wpdimages = [];
            fileInfo.filter((info) => {
                return info.type === 'file' && !info.name.endsWith('.json');
            }).forEach((info) => {
                let mimeType = '';
                if (info.name.endsWith('.pdf')) {
                    mimeType = 'application/pdf';
                } else {
                    mimeType = 'image/png';
                }
                const nameRegexp = new RegExp(
                    projectName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/', 'i'
                );
                const wpdimage = tarReader.getFileBlob(info.name, mimeType);
                wpdimage.name = info.name.replace(nameRegexp, '');
                wpdimages.push(wpdimage);
            });

            let wpdjson = JSON.parse(tarReader.getTextFile(projectName + '/wpd.json'));

            wpd.imageManager.initializeFileManager(wpdimages);
            await wpd.imageManager.loadFromFile(wpdimages[0], true);
            resumeFromJSON(wpdjson);
            wpd.tree.refresh();
            if (!quiet) {
                wpd.messagePopup.show(wpd.gettext('import-json'),
                    wpd.gettext('json-data-loaded'));
            }
            afterProjectLoaded();
            if (!fromServer && wpd.serverProjects && wpd.serverProjects.setLocalProject) {
                wpd.serverProjects.setLocalProject(file.name);
            }
            return true;
        }
        wpd.messagePopup.show(wpd.gettext('invalid-project'), wpd.gettext('invalid-project-msg'));
        return false;
    }

    function afterProjectLoaded() {
        const plotData = wpd.appData.getPlotData();
        // if we have a bunch of datasets, then select the dataset group
        if (plotData.getDatasetCount() > 0) {
            wpd.tree.selectPath("/" + wpd.gettext("datasets"));
        }
    }

    function isProjectFileName(name) {
        name = name.toLowerCase();
        return name.endsWith(".tar") || name.endsWith(".tar.gz") || name.endsWith(".tgz");
    }

    function read() {
        const $fileInput = document.getElementById('import-json-file');
        wpd.popup.close('import-json-window');
        if ($fileInput.files.length === 1) {
            let file = $fileInput.files[0];
            // Browsers report inconsistent (or empty) MIME types for
            // .tar/.tar.gz/.tgz uploads, so route by extension instead;
            // readProjectFile() itself sniffs the gzip magic number to
            // decide whether decompression is needed.
            const name = file.name.toLowerCase();
            if (name.endsWith(".json")) {
                readJSONFileOnly(file);
            } else if (isProjectFileName(name)) {
                readProjectFile(file);
            } else {
                wpd.messagePopup.show(wpd.gettext("invalid-project"),
                    wpd.gettext("invalid-project-msg"));
            }
        }
    }

    function loadCloudProject(projectId) {
        let cloudProject = new wpd.CloudProject(projectId);
        cloudProject.download().then(
            (projectFiles) => {
                let wpdimages = cloudProject.getAllProjectImages();
                wpd.imageManager.initializeFileManager(wpdimages);
                return wpd.imageManager.loadFromFile(wpdimages[0], true);
            },
            (err) => {
                wpd.messagePopup.show(wpd.gettext("invalid-project"), err);
                wpd.loadDefaultImage();
            }
        ).then(() => cloudProject.getProjectJSON()).then((wpdjson) => {
            resumeFromJSON(wpdjson);
            wpd.tree.refresh();
            afterProjectLoaded();
        }).catch((err) => {
            console.log(err)
        });
    }

    function updateCloudProject() {
        // existing project
        if (gcloudProject != null) {
            gcloudProject.upload();
        }

        // new project

    }

    return {
        save: save,
        load: load,
        downloadJSON: downloadJSON,
        downloadProject: downloadProject,
        buildProjectFile: buildProjectFile,
        getProjectName: getProjectName,
        read: read,
        readProjectFile: readProjectFile,
        readJSONFileOnly: readJSONFileOnly,
        isProjectFileName: isProjectFileName,
        loadCloudProject: loadCloudProject,
        updateCloudProject: updateCloudProject
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.scriptInjector = (function() {
    function start() {
        wpd.popup.show('runScriptPopup');
    }

    function cancel() {
        wpd.popup.close('runScriptPopup');
    }

    function load() {
        var $scriptFileInput = document.getElementById('runScriptFileInput');
        wpd.popup.close('runScriptPopup');
        if ($scriptFileInput.files.length == 1) {
            var fileReader = new FileReader();
            fileReader.onload = function() {
                if (typeof wpdscript !== "undefined") {
                    wpdscript = null;
                }
                eval(fileReader.result);
                if (typeof wpdscript !== "wpdscript") {
                    window["wpdscript"] = wpdscript;
                    wpdscript.run();
                }
            };
            fileReader.readAsText($scriptFileInput.files[0]);
        }
    }

    function injectHTML() {}

    function injectCSS() {}

    return {
        start: start,
        cancel: cancel,
        load: load
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Projects in the "projects" folder next to the app, e.g. index.html?project=name.tar.gz
// opens projects/name.tar.gz.
//
// Any web server can serve that folder read-only; projects/index.json lists
// the projects (`npm run build` writes it). WPD's own server (server.js) also
// answers api/config, and when it is started with project writes turned on
// the app can save projects back into the folder (PUT api/projects/<name>).
// URLs are relative, so this also works when WPD is served from a sub-path
// such as /wpd/.
wpd.serverProjects = (function() {

    // Same rules as server.js: Unicode names are allowed and nested folders
    // are separated by "/", e.g. 00_Inbox/VADBP69S/图5.tar.gz.
    const PROJECT_EXT = /\.(tar\.gz|tgz|tar|json)$/i;
    const PROJECT_SEGMENT = /^[\p{L}\p{N}_][\p{L}\p{N} _.+()\-]{0,150}$/u;
    const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

    let configPromise = null;
    let currentProject = null; // file name of the project loaded from (or saved to) the server
    let localProjectName = null; // project loaded from disk, not (yet) saved to the server
    const expandedFolders = new Set();
    const baseTitle = typeof document !== 'undefined' ? document.title : 'UninoPlot';

    function normalizeProjectName(name) {
        if (typeof name !== 'string') {
            return null;
        }
        const value = name.trim().replace(/\\/g, '/');
        if (!value || value.startsWith('/') || value.includes('\0') || value.length > 512) {
            return null;
        }
        const parts = value.split('/');
        if (parts.some((part) => !part || part === '.' || part === '..' || part.startsWith('.') ||
                part.endsWith('.') || part.endsWith(' '))) {
            return null;
        }
        if (!PROJECT_EXT.test(parts[parts.length - 1])) {
            return null;
        }
        for (const part of parts) {
            if (!PROJECT_SEGMENT.test(part)) {
                return null;
            }
            const base = part.replace(PROJECT_EXT, '');
            if (!base || WINDOWS_RESERVED.test(base)) {
                return null;
            }
        }
        return parts.join('/');
    }

    function isValidName(name) {
        return normalizeProjectName(name) !== null;
    }

    function projectURL(name) {
        const normalized = normalizeProjectName(name) || name;
        return 'projects/' + normalized.split('/').map(encodeURIComponent).join('/');
    }

    function isAvailable() {
        // the desktop app loads WPD from file://, with no server to ask
        return window.location.protocol === 'http:' || window.location.protocol === 'https:';
    }

    // {projectWrites: bool}; a server without api/config (any static host) is read-only
    function getConfig() {
        if (configPromise == null) {
            if (!isAvailable()) {
                configPromise = Promise.resolve({
                    projectWrites: false
                });
            } else {
                configPromise = fetch('api/config', {
                        cache: 'no-store'
                    })
                    .then((res) => res.ok ? res.json() : {})
                    .catch(() => ({}))
                    .then((config) => ({
                        projectWrites: config != null && config.projectWrites === true
                    }));
            }
        }
        return configPromise;
    }

    async function canSave() {
        return (await getConfig()).projectWrites;
    }

    // [{name, size}] from projects/index.json; [] if there is none
    async function list() {
        if (!isAvailable()) {
            return [];
        }
        try {
            const res = await fetch('projects/index.json', {
                cache: 'no-cache'
            });
            if (!res.ok) {
                return [];
            }
            const index = await res.json();
            const projects = Array.isArray(index.projects) ? index.projects : [];
            return projects.filter((p) => p != null && isValidName(p.name));
        } catch (err) {
            return [];
        }
    }

    function _baseName(name) {
        return name.replace(/\.(tar\.gz|tgz|tar|json)$/i, '');
    }

    function _isChineseUi() {
        const lang = (document.documentElement.lang || navigator.language || '').toLowerCase();
        return lang.startsWith('zh');
    }

    function _ensureProjectBanner() {
        if (typeof document === 'undefined') {
            return null;
        }
        let banner = document.getElementById('currentProjectBanner');
        if (banner != null) {
            return banner;
        }
        const anchor = document.getElementById('topContainer');
        if (anchor == null || anchor.parentNode == null) {
            return null;
        }
        banner = document.createElement('div');
        banner.id = 'currentProjectBanner';
        banner.className = 'current-project-banner';
        const caption = document.createElement('span');
        caption.className = 'current-project-caption';
        caption.textContent = _isChineseUi() ? '当前项目' : 'Current project';
        const name = document.createElement('strong');
        name.id = 'currentProjectName';
        const path = document.createElement('span');
        path.id = 'currentProjectPath';
        path.className = 'current-project-path';
        const sep = document.createElement('span');
        sep.className = 'current-project-sep';
        sep.textContent = '·';
        banner.appendChild(caption);
        banner.appendChild(name);
        banner.appendChild(sep);
        banner.appendChild(path);
        anchor.parentNode.insertBefore(banner, anchor.nextSibling);
        return banner;
    }

    function _updateProjectBanner() {
        const banner = _ensureProjectBanner();
        if (banner == null) {
            return;
        }
        const nameEl = document.getElementById('currentProjectName');
        const pathEl = document.getElementById('currentProjectPath');
        const caption = banner.querySelector('.current-project-caption');
        if (caption) {
            caption.textContent = _isChineseUi() ? '当前项目' : 'Current project';
        }
        if (currentProject) {
            const base = _baseName(currentProject);
            const name = base.split('/').pop();
            nameEl.textContent = name;
            pathEl.textContent = 'projects/' + currentProject;
            pathEl.title = 'projects/' + currentProject;
            banner.classList.add('has-project');
            banner.classList.remove('is-local');
            document.title = baseTitle + ' — ' + name;
        } else if (localProjectName) {
            const name = _baseName(localProjectName).split('/').pop();
            nameEl.textContent = name;
            pathEl.textContent = _isChineseUi() ? '本地文件（尚未保存到服务器）' : 'Local file (not saved to server yet)';
            pathEl.title = localProjectName;
            banner.classList.add('has-project', 'is-local');
            document.title = baseTitle + ' — ' + name;
        } else {
            nameEl.textContent = _isChineseUi() ? '未打开项目' : 'No project open';
            pathEl.textContent = _isChineseUi() ? 'projects/ 下选择或保存工程' : 'choose or save a project under projects/';
            pathEl.title = '';
            banner.classList.remove('has-project', 'is-local');
            document.title = baseTitle;
        }
    }

    function _setCurrentProject(name) {
        currentProject = name;
        localProjectName = null;
        document.getElementById('project-name-input').value = _baseName(name);
        _updateProjectBanner();
        // so that reloading the page opens the same project
        const url = new URL(window.location.href);
        url.searchParams.set('project', name);
        window.history.replaceState(window.history.state, '', url.toString());
    }

    function setLocalProject(name) {
        currentProject = null;
        localProjectName = name || null;
        if (localProjectName) {
            const input = document.getElementById('project-name-input');
            if (input) {
                input.value = _baseName(localProjectName);
            }
        }
        _updateProjectBanner();
    }

    function getCurrentProject() {
        return currentProject;
    }

    function _showLoadError(name, detail) {
        wpd.messagePopup.show(wpd.gettext('invalid-project'),
            wpd.gettext('server-project-load-failed') + '<br/><br/>' +
            wpd.utils.escapeHTML(name) + (detail ? ' (' + wpd.utils.escapeHTML(detail) + ')' : ''));
    }

    // Load projects/<name>. Resolves to true if the project was loaded.
    // `quiet` skips the "loaded" message (used when WPD opens with ?project=).
    async function load(name, quiet) {
        const normalized = normalizeProjectName(name);
        if (normalized == null) {
            _showLoadError(name);
            return false;
        }
        name = normalized;
        wpd.busyNote.show();
        let blob;
        try {
            const res = await fetch(projectURL(name), {
                cache: 'no-cache'
            });
            if (!res.ok) {
                throw new Error(res.status === 404 ? wpd.gettext('server-project-not-found') :
                    'HTTP ' + res.status);
            }
            blob = await res.blob();
        } catch (err) {
            _showLoadError(name, err.message);
            return false;
        } finally {
            wpd.busyNote.close();
        }

        const file = new File([blob], name);
        let loaded;
        if (name.toLowerCase().endsWith('.json')) {
            // a JSON-only project has no images: it goes on the image already open
            try {
                await wpd.saveResume.readJSONFileOnly(file, quiet, true);
                loaded = true;
            } catch (err) {
                console.log(err);
                _showLoadError(name, err.message);
                loaded = false;
            }
        } else {
            loaded = await wpd.saveResume.readProjectFile(file, quiet, true);
        }
        if (loaded) {
            _setCurrentProject(name);
        }
        return loaded;
    }

    // Save the current project to projects/<project name>.tar.gz.
    async function save(overwrite) {
        const projectName = wpd.saveResume.getProjectName();
        wpd.busyNote.show();
        let res, fileName, requestedName, saveError = '';
        try {
            const project = await wpd.saveResume.buildProjectFile(projectName);
            fileName = project.fileName;
            requestedName = normalizeProjectName(fileName);
            if (requestedName == null) {
                throw new Error('invalid project name: ' + fileName);
            }
            const headers = {
                'Content-Type': 'application/octet-stream',
                'X-WPD-Request': '1'
            };
            // saving over the project that is open needs no confirmation
            if (overwrite || requestedName === currentProject) {
                headers['X-WPD-Overwrite'] = '1';
            }
            res = await fetch('api/projects/' + requestedName.split('/').map(encodeURIComponent).join('/'), {
                method: 'PUT',
                headers: headers,
                body: project.bytes
            });
        } catch (err) {
            res = null;
            saveError = err && err.message ? err.message : String(err);
        } finally {
            wpd.busyNote.close();
        }

        if (res != null && res.status === 409) {
            wpd.okCancelPopup.show(wpd.gettext('server-project-exists'),
                wpd.utils.escapeHTML(fileName) + '<br/><br/>' + wpd.gettext('server-project-overwrite'),
                () => save(true), () => {}, wpd.gettext('server-project-overwrite-button'));
            return false;
        }
        if (res == null || !res.ok) {
            let detail = saveError;
            if (res != null) {
                try {
                    detail = (await res.json()).error || '';
                } catch (err) {
                    detail = 'HTTP ' + res.status;
                }
            }
            // Keep the save dialog open so the name/path can be corrected.
            wpd.messagePopup.show(wpd.gettext('server-project-save-failed'),
                wpd.gettext('server-project-save-failed-msg') +
                (detail ? '<br/><br/>(' + wpd.utils.escapeHTML(detail) + ')' : ''));
            return false;
        }
        let savedName = requestedName;
        try {
            const payload = await res.json();
            if (payload && typeof payload.name === 'string') {
                savedName = normalizeProjectName(payload.name) || requestedName;
            }
        } catch (err) {
            // the response body is optional for this UI update
        }
        wpd.popup.close('export-json-window');
        _setCurrentProject(savedName);
        wpd.messagePopup.show(wpd.gettext('server-project-saved'),
            wpd.gettext('server-project-saved-msg') + '<br/><br/>projects/' + wpd.utils.escapeHTML(savedName));
        return true;
    }

    // "Save" popup: offer "Save to Server" only when the server allows it
    async function updateSaveOptions() {
        const writable = await canSave();
        document.getElementById('save-to-server-button').style.display = writable ? '' : 'none';
        document.getElementById('save-to-server-note').style.display = writable ? '' : 'none';
    }

    function _formatSize(bytes) {
        if (!(bytes >= 0)) {
            return '';
        }
        if (bytes < 1024 * 1024) {
            return Math.max(1, Math.round(bytes / 1024)) + ' KB';
        }
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function _projectSize(project) {
        return _formatSize(project.size);
    }

    function _appendProject(container, project, label) {
        const $item = document.createElement('li');
        $item.className = 'server-project-file';
        const $link = document.createElement('a');
        $link.href = '?project=' + encodeURIComponent(project.name);
        $link.textContent = label || project.name;
        $link.title = project.name;
        $link.onclick = (ev) => {
            ev.preventDefault();
            wpd.popup.close('server-projects-window');
            load(project.name);
        };
        $item.appendChild($link);
        const size = _projectSize(project);
        if (size) {
            const $size = document.createElement('span');
            $size.className = 'server-project-size';
            $size.textContent = size;
            $item.appendChild($size);
        }
        container.appendChild($item);
    }

    function _countProjects(node) {
        let count = node.projects.length;
        for (const child of node.folders.values()) {
            count += _countProjects(child);
        }
        return count;
    }

    // Render a folder tree of <details>/<summary> groups so a large projects
    // folder does not dump every path at once. Folders start collapsed; open
    // state is remembered while the page stays open.
    function _renderTree(container, node, prefix) {
        const folderNames = [...node.folders.keys()].sort((a, b) => a.localeCompare(b));
        for (const folder of folderNames) {
            const child = node.folders.get(folder);
            const path = prefix ? prefix + '/' + folder : folder;
            const $item = document.createElement('li');
            $item.className = 'server-project-group';
            const $details = document.createElement('details');
            $details.className = 'server-project-folder';
            $details.dataset.path = path;
            if (expandedFolders.has(path)) {
                $details.open = true;
            }
            $details.addEventListener('toggle', () => {
                if ($details.open) {
                    expandedFolders.add(path);
                } else {
                    expandedFolders.delete(path);
                }
            });
            const $summary = document.createElement('summary');
            $summary.appendChild(document.createTextNode(folder));
            const $count = document.createElement('span');
            $count.className = 'server-project-count';
            $count.textContent = '(' + _countProjects(child) + ')';
            $summary.appendChild($count);
            $summary.title = path;
            $details.appendChild($summary);
            const $children = document.createElement('ul');
            _renderTree($children, child, path);
            $details.appendChild($children);
            $item.appendChild($details);
            container.appendChild($item);
        }
        const projects = node.projects.slice().sort((a, b) => a.name.localeCompare(b.name));
        for (const project of projects) {
            _appendProject(container, project, prefix ? project.name.split('/').pop() : project.name);
        }
    }

    // "Load Project From Server" popup
    async function showList() {
        const $list = document.getElementById('server-projects-list');
        const $empty = document.getElementById('server-projects-empty');
        $list.innerHTML = '';
        $empty.style.display = 'none';
        wpd.popup.show('server-projects-window');

        const projects = await list();
        if (projects.length === 0) {
            $empty.style.display = '';
            return;
        }
        const tree = {
            folders: new Map(),
            projects: []
        };
        for (const project of projects) {
            const parts = project.name.split('/');
            let node = tree;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!node.folders.has(parts[i])) {
                    node.folders.set(parts[i], {
                        folders: new Map(),
                        projects: []
                    });
                }
                node = node.folders.get(parts[i]);
            }
            node.projects.push(project);
        }
        _renderTree($list, tree, '');
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            // capture phase, before main.js's capture listener runs initialLayout
            document.addEventListener('DOMContentLoaded', _updateProjectBanner, true);
        } else {
            _updateProjectBanner();
        }
    }

    return {
        isValidName: isValidName,
        normalizeProjectName: normalizeProjectName,
        isAvailable: isAvailable,
        getConfig: getConfig,
        canSave: canSave,
        list: list,
        load: load,
        save: save,
        getCurrentProject: getCurrentProject,
        setLocalProject: setLocalProject,
        updateSaveOptions: updateSaveOptions,
        showList: showList
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Shared entry point for exporting a set of "tables" (one per dataset or
// measurement) to a non-CSV format: MATLAB (.mat), Excel (.xlsx) or a
// dependency-free Python (.py) script. CSV export is left to the existing,
// already-working generateCSV() implementations in dataExport.js/dataTable.js.
//
// A table looks like: { name: string, headers: [string,...], rows: [[value,...],...] }
// where each value is a JS number, string, or null/undefined/'' for a blank cell.
var wpd = wpd || {};

wpd.tableExport = (function() {

    var PYTHON_KEYWORDS = {
        "false": 1,
        "none": 1,
        "true": 1,
        "and": 1,
        "as": 1,
        "assert": 1,
        "async": 1,
        "await": 1,
        "break": 1,
        "class": 1,
        "continue": 1,
        "def": 1,
        "del": 1,
        "elif": 1,
        "else": 1,
        "except": 1,
        "finally": 1,
        "for": 1,
        "from": 1,
        "global": 1,
        "if": 1,
        "import": 1,
        "in": 1,
        "is": 1,
        "lambda": 1,
        "nonlocal": 1,
        "not": 1,
        "or": 1,
        "pass": 1,
        "raise": 1,
        "return": 1,
        "try": 1,
        "while": 1,
        "with": 1,
        "yield": 1
    };

    function sanitizePyName(name, usedNames) {
        var cleaned = String(name || 'dataset').replace(/[^A-Za-z0-9_]/g, '_');
        if (!/^[A-Za-z_]/.test(cleaned)) {
            cleaned = '_' + cleaned;
        }
        if (PYTHON_KEYWORDS.hasOwnProperty(cleaned.toLowerCase())) {
            cleaned += '_';
        }

        var base = cleaned;
        var candidate = cleaned;
        var suffix = 1;
        while (usedNames.hasOwnProperty(candidate)) {
            candidate = base + '_' + suffix;
            suffix++;
        }
        usedNames[candidate] = true;
        return candidate;
    }

    function formatPythonValue(value) {
        if (value === null || value === undefined || value === '') {
            return 'None';
        }
        if (typeof value === 'number') {
            if (isNaN(value)) {
                return "float('nan')";
            }
            if (!isFinite(value)) {
                return value > 0 ? "float('inf')" : "float('-inf')";
            }
            return String(value);
        }
        return JSON.stringify(String(value));
    }

    function toPythonText(tables) {
        var lines = [];
        lines.push('# Data exported from WebPlotDigitizer (https://automeris.io)');
        lines.push('# Each dataset below is a list of row dictionaries, ready to use directly');
        lines.push('# or via pandas, e.g.: import pandas as pd; df = pd.DataFrame(Dataset1)');
        lines.push('');

        var usedNames = {};
        tables.forEach(function(table) {
            var varName = sanitizePyName(table.name, usedNames);
            lines.push(varName + ' = [');
            table.rows.forEach(function(row) {
                var fields = table.headers.map(function(header, i) {
                    return JSON.stringify(String(header)) + ': ' + formatPythonValue(row[i]);
                });
                lines.push('    {' + fields.join(', ') + '},');
            });
            lines.push(']');
            lines.push('');
        });

        return lines.join('\n');
    }

    // format: 'mat' | 'xlsx' | 'python'. CSV is handled separately by callers.
    async function download(format, tables, filenameBase) {
        if (format === 'mat') {
            wpd.download.file(wpd.matWriter.build(tables), filenameBase + '.mat',
                'application/x-matlab-data');
        } else if (format === 'xlsx') {
            const xlsxBytes = await wpd.xlsxWriter.build(tables);
            wpd.download.file(xlsxBytes, filenameBase + '.xlsx',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        } else if (format === 'python') {
            wpd.download.file(toPythonText(tables), filenameBase + '.py', 'text/x-python');
        }
    }

    return {
        toPythonText: toPythonText,
        download: download
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Builds a minimal, valid .xlsx workbook (one worksheet per table) using
// only inline strings (no shared-strings table, no styles) so the whole
// thing can be generated without any third-party spreadsheet library.
var wpd = wpd || {};

wpd.xlsxWriter = (function() {

    function escapeXml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function columnLetter(colIndex) {
        var letters = '';
        var n = colIndex + 1;
        while (n > 0) {
            var rem = (n - 1) % 26;
            letters = String.fromCharCode(65 + rem) + letters;
            n = Math.floor((n - 1) / 26);
        }
        return letters;
    }

    // Excel worksheet names: <=31 chars, no \ / ? * [ ] : , not blank,
    // can't start/end with an apostrophe, must be unique (case-insensitive).
    function sanitizeSheetName(name, usedNames) {
        var cleaned = String(name || 'Sheet').replace(/[\\\/\?\*\[\]:]/g, '_');
        cleaned = cleaned.replace(/^'+|'+$/g, '_');
        if (cleaned.length === 0) {
            cleaned = 'Sheet';
        }
        cleaned = cleaned.substring(0, 31);

        var base = cleaned;
        var candidate = cleaned;
        var suffix = 1;
        while (usedNames.hasOwnProperty(candidate.toLowerCase())) {
            var suffixStr = '_' + suffix;
            candidate = base.substring(0, 31 - suffixStr.length) + suffixStr;
            suffix++;
        }
        usedNames[candidate.toLowerCase()] = true;
        return candidate;
    }

    function cellXml(rowIndex, colIndex, value) {
        var ref = columnLetter(colIndex) + (rowIndex + 1);
        if (value === null || value === undefined || value === '') {
            return '';
        }
        if (typeof value === 'number' && isFinite(value)) {
            return '<c r="' + ref + '"><v>' + value + '</v></c>';
        }
        return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' +
            escapeXml(value) + '</t></is></c>';
    }

    function buildSheetXml(table) {
        var rowsXml = '';
        var colCount = table.headers.length;

        var headerCells = '';
        for (var c = 0; c < colCount; c++) {
            headerCells += cellXml(0, c, table.headers[c]);
        }
        rowsXml += '<row r="1">' + headerCells + '</row>';

        for (var r = 0; r < table.rows.length; r++) {
            var rowCells = '';
            for (var c2 = 0; c2 < colCount; c2++) {
                rowCells += cellXml(r + 1, c2, table.rows[r][c2]);
            }
            rowsXml += '<row r="' + (r + 2) + '">' + rowCells + '</row>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
            '<sheetData>' + rowsXml + '</sheetData>' +
            '</worksheet>';
    }

    // tables: [{ name: string, headers: [string,...], rows: [[value,...],...] }, ...]
    async function build(tables) {
        var usedNames = {};
        var sheetNames = tables.map(function(t) {
            return sanitizeSheetName(t.name, usedNames);
        });

        var files = [];

        var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
            '<Default Extension="xml" ContentType="application/xml"/>' +
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>';
        tables.forEach(function(t, i) {
            contentTypes += '<Override PartName="/xl/worksheets/sheet' + (i + 1) +
                '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        });
        contentTypes += '</Types>';
        files.push({
            name: '[Content_Types].xml',
            data: contentTypes
        });

        files.push({
            name: '_rels/.rels',
            data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
                '</Relationships>'
        });

        var sheetsXml = '';
        var workbookRels =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
        tables.forEach(function(t, i) {
            var rId = 'rId' + (i + 1);
            sheetsXml += '<sheet name="' + escapeXml(sheetNames[i]) + '" sheetId="' + (i + 1) +
                '" r:id="' + rId + '"/>';
            workbookRels += '<Relationship Id="' + rId +
                '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' +
                (i + 1) + '.xml"/>';
        });
        workbookRels += '</Relationships>';

        files.push({
            name: 'xl/workbook.xml',
            data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                '<sheets>' + sheetsXml + '</sheets>' +
                '</workbook>'
        });

        files.push({
            name: 'xl/_rels/workbook.xml.rels',
            data: workbookRels
        });

        tables.forEach(function(t, i) {
            files.push({
                name: 'xl/worksheets/sheet' + (i + 1) + '.xml',
                data: buildSheetXml(t)
            });
        });

        return wpd.zipWriter.build(files);
    }

    return {
        build: build
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

// Minimal ZIP archive writer. Entries are DEFLATE-compressed via the
// browser's native Compression Streams API (wpd.compression) when
// available, falling back to the uncompressed "store" method otherwise.
// Sufficient to build well-formed .xlsx/.docx-style OOXML packages without
// a third-party dependency.
var wpd = wpd || {};

wpd.zipWriter = (function() {

    var crcTable = null;

    function buildCRCTable() {
        var table = new Uint32Array(256);
        for (var n = 0; n < 256; n++) {
            var c = n;
            for (var k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[n] = c >>> 0;
        }
        return table;
    }

    function crc32(bytes) {
        if (crcTable == null) {
            crcTable = buildCRCTable();
        }
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++) {
            crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function toUTF8Bytes(str) {
        return new TextEncoder().encode(str);
    }

    // DOS date/time encoding used by the ZIP format (local time not tracked,
    // a fixed timestamp is fine since it has no bearing on file validity).
    function dosDateTime() {
        var d = new Date();
        var dosTime = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) |
            ((Math.floor(d.getSeconds() / 2)) & 0x1f);
        var dosDate = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0xf) << 5) |
            (d.getDate() & 0x1f);
        return {
            time: dosTime,
            date: dosDate
        };
    }

    // Small helper to accumulate bytes and write little-endian integers.
    function ByteWriter() {
        this.chunks = [];
        this.length = 0;
    }
    ByteWriter.prototype.pushBytes = function(bytes) {
        this.chunks.push(bytes);
        this.length += bytes.length;
    };
    ByteWriter.prototype.pushUint16 = function(val) {
        this.pushBytes(new Uint8Array([val & 0xff, (val >>> 8) & 0xff]));
    };
    ByteWriter.prototype.pushUint32 = function(val) {
        this.pushBytes(new Uint8Array([val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff,
            (val >>> 24) & 0xff
        ]));
    };
    ByteWriter.prototype.toUint8Array = function() {
        var out = new Uint8Array(this.length);
        var offset = 0;
        for (var i = 0; i < this.chunks.length; i++) {
            out.set(this.chunks[i], offset);
            offset += this.chunks[i].length;
        }
        return out;
    };

    // files: [{ name: 'xl/workbook.xml', data: string|Uint8Array }, ...]
    async function build(files) {
        var localWriter = new ByteWriter();
        var centralWriter = new ByteWriter();
        var offsets = [];
        var dt = dosDateTime();
        var canDeflate = wpd.compression.supportsDeflateRaw();
        var i;

        for (i = 0; i < files.length; i++) {
            var nameBytes = toUTF8Bytes(files[i].name);
            var rawData = (typeof files[i].data === 'string') ? toUTF8Bytes(files[i].data) :
                files[i].data;
            var crc = crc32(rawData); // ZIP always CRCs the uncompressed data

            var method = 0; // store
            var storedData = rawData;
            if (canDeflate) {
                storedData = await wpd.compression.deflateRaw(rawData);
                method = 8; // deflate
            }

            var localOffset = localWriter.length;
            offsets.push(localOffset);

            // Local file header
            localWriter.pushUint32(0x04034b50);
            localWriter.pushUint16(20); // version needed
            localWriter.pushUint16(0x0800); // general purpose flag: UTF-8 filenames
            localWriter.pushUint16(method);
            localWriter.pushUint16(dt.time);
            localWriter.pushUint16(dt.date);
            localWriter.pushUint32(crc);
            localWriter.pushUint32(storedData.length); // compressed size
            localWriter.pushUint32(rawData.length); // uncompressed size
            localWriter.pushUint16(nameBytes.length);
            localWriter.pushUint16(0); // extra field length
            localWriter.pushBytes(nameBytes);
            localWriter.pushBytes(storedData);

            // Central directory header
            centralWriter.pushUint32(0x02014b50);
            centralWriter.pushUint16(20); // version made by
            centralWriter.pushUint16(20); // version needed
            centralWriter.pushUint16(0x0800);
            centralWriter.pushUint16(method);
            centralWriter.pushUint16(dt.time);
            centralWriter.pushUint16(dt.date);
            centralWriter.pushUint32(crc);
            centralWriter.pushUint32(storedData.length);
            centralWriter.pushUint32(rawData.length);
            centralWriter.pushUint16(nameBytes.length);
            centralWriter.pushUint16(0); // extra field length
            centralWriter.pushUint16(0); // comment length
            centralWriter.pushUint16(0); // disk number start
            centralWriter.pushUint16(0); // internal file attributes
            centralWriter.pushUint32(0); // external file attributes
            centralWriter.pushUint32(localOffset);
            centralWriter.pushBytes(nameBytes);
        }

        var centralDirOffset = localWriter.length;
        var centralDirSize = centralWriter.length;

        var endWriter = new ByteWriter();
        endWriter.pushUint32(0x06054b50);
        endWriter.pushUint16(0); // disk number
        endWriter.pushUint16(0); // disk with central dir
        endWriter.pushUint16(files.length); // entries on this disk
        endWriter.pushUint16(files.length); // total entries
        endWriter.pushUint32(centralDirSize);
        endWriter.pushUint32(centralDirOffset);
        endWriter.pushUint16(0); // comment length

        var finalWriter = new ByteWriter();
        finalWriter.pushBytes(localWriter.toUint8Array());
        finalWriter.pushBytes(centralWriter.toUint8Array());
        finalWriter.pushBytes(endWriter.toUint8Array());
        return finalWriter.toUint8Array();
    }

    return {
        build: build,
        crc32: crc32
    };
})();
/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.initApp = function() { // This is run when the page loads.
    wpd.browserInfo.checkBrowser();
    wpd.layoutManager.initialLayout();
    wpd.handleLaunchArgs();
    wpd.log();
    document.getElementById('loadingCurtain').style.display = 'none';
};

// showLoadPopup: false keeps the "Load Image" popup closed (e.g. so it doesn't
// cover an error message)
wpd.loadDefaultImage = function(showLoadPopup = true) {
    // Need to initialize file manager alongside loading image.
    // TODO: clean up file manager initialization!
    let loadImage = async function() {
        let response = await fetch("start.png");
        let data = await response.blob();
        let metadata = {
            type: "image/png"
        };
        let file = new File([data], "start.png", metadata);
        wpd.imageManager.initializeFileManager([file]);
        await wpd.imageManager.loadFromFile(file);
        wpd.busyNote.close();
        if (showLoadPopup && !wpd.browserInfo.isElectronBrowser()) {
            wpd.popup.show('loadNewImage');
        }
    };
    loadImage();
}

wpd.handleLaunchArgs = function() {
    const params = new URLSearchParams(window.location.search);
    // ?project=name.tar.gz opens projects/name.tar.gz (see serverProjects.js)
    const projectName = params.get("project");
    // fetch a project with specific ID from the backend if a projectid argument is provided:
    const projectId = params.get("projectId");
    if (projectName != null && projectName !== "" && wpd.serverProjects.isAvailable()) {
        wpd.serverProjects.load(projectName, true).then((loaded) => {
            if (!loaded) {
                // load() has shown why
                wpd.loadDefaultImage(false);
            }
        });
    } else if (projectId != null) {
        wpd.saveResume.loadCloudProject(projectId);
    } else {
        // Keep the start image in the background, but do not auto-open a modal.
        // Load Image/PDF and Load Project remain available from the toolbar.
        wpd.loadDefaultImage(false);
    }
};

document.addEventListener("DOMContentLoaded", wpd.initApp, true);

// Get user confirmation before navigating away (the desktop app shows its own
// prompt for this, see desktop/index.js)
window.onbeforeunload = function() {
    return true;
};

wpd.exit = function() {
    // provided by the desktop app's preload script
    if (window.wpdDesktop) {
        window.wpdDesktop.exit();
    }
}
// Workspace commands also work after a toolbar click moves focus off the canvas.
window.addEventListener('keydown', function(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || event.keyCode === 229) return;
    const target = event.target;
    if (target.isContentEditable || target.closest?.('textarea,select,input:not([type=button]):not([type=submit]),[role=textbox]')) return;

    let id;
    if (event.altKey && event.code === 'KeyX') id = 'extended-crosshair-btn';
    if (!event.altKey && event.code === 'KeyA') id = 'manual-select-button';
    if (!event.altKey && event.code === 'KeyS') id = 'manual-adjust-button';
    if (!event.altKey && event.code === 'KeyD') id = 'delete-point-button';
    if (event.altKey && event.code === 'KeyE') id = 'edit-data-labels';
    if (!id) return;
    const button = document.getElementById(id);
    if (!button || button.disabled || !button.getClientRects().length ||
        getComputedStyle(button).visibility !== 'visible') return;
    if ([...document.querySelectorAll('.popup,dialog[open],[role=dialog]')].some(
        popup => popup.getClientRects().length && getComputedStyle(popup).visibility === 'visible')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) button.click();
}, true);
