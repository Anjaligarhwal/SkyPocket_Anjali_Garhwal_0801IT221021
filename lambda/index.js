const AWS = require('aws-sdk');

// Set AWS region explicitly
const AWS_REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';
AWS.config.update({ region: AWS_REGION });

// Initialize AWS services with explicit region
const s3 = new AWS.S3({ region: AWS_REGION });
const dynamodb = new AWS.DynamoDB.DocumentClient({ region: AWS_REGION });

const BUCKET_NAME = 'skypocket-demo-2024-unique'; // Replace with your bucket name
const TABLE_NAME = 'SkyPocketFiles';

// Log initialization
console.log('Lambda initialized:', {
    bucket: BUCKET_NAME,
    table: TABLE_NAME,
    region: AWS_REGION,
    awsRegion: AWS.config.region,
    envRegion: process.env.AWS_REGION
});

exports.handler = async (event) => {
    // Wrap everything in try-catch to ensure we always return a response
    try {
        console.log('=== Lambda Invocation Start ===');
        console.log('Event received:', JSON.stringify(event, null, 2));
        console.log('Environment:', {
            region: AWS.config.region || process.env.AWS_REGION,
            table: TABLE_NAME,
            bucket: BUCKET_NAME
        });
        
        const headers = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type,Authorization',
            'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
            'Content-Type': 'application/json'
        };

        // Handle preflight (support both REST and HTTP API)
        const method = event.httpMethod || event.requestContext?.http?.method || event.requestContext?.httpMethod;
        if (method === 'OPTIONS') {
            return { statusCode: 200, headers, body: '' };
        }

        // Support both REST API (event.path) and HTTP API (event.rawPath or event.requestContext.path)
        let path = event.path || event.rawPath || event.requestContext?.path || event.requestContext?.http?.path || '';
        
        // Remove stage prefix if present (e.g., /prod/files -> /files)
        path = path.replace(/^\/[^/]+/, '') || path;
        if (!path.startsWith('/')) {
            path = '/' + path;
        }
        
        console.log('Received request:', { path, method, eventPath: event.path, rawPath: event.rawPath });
        
        // Get user ID from authorization header (case-insensitive)
        // API Gateway normalizes headers, but we check both cases
        const headers_lower = {};
        if (event.headers) {
            Object.keys(event.headers).forEach(key => {
                headers_lower[key.toLowerCase()] = event.headers[key];
            });
        }
        const userId = headers_lower.authorization || event.headers?.Authorization || event.headers?.authorization || 'anonymous';
        
        console.log('User ID:', userId);

        // Health check endpoint
        if (path === '/health' && method === 'GET') {
            return {
                statusCode: 200,
                headers,
                body: JSON.stringify({ 
                    status: 'ok', 
                    timestamp: new Date().toISOString(),
                    region: AWS_REGION,
                    bucket: BUCKET_NAME,
                    table: TABLE_NAME
                })
            };
        }

        if (path === '/upload' && method === 'POST') {
            return await handleUpload(event, userId, headers);
        } else if (path === '/files' && method === 'GET') {
            return await handleListFiles(userId, headers);
        } else if (path.startsWith('/download/') && method === 'GET') {
            return await handleDownload(event, userId, headers, path);
        } else if (path.startsWith('/delete/') && method === 'DELETE') {
            return await handleDelete(event, userId, headers, path);
        } else if (path.startsWith('/share/') && method === 'GET') {
            return await handleShare(event, headers, path);
        }

        console.log('Path not found:', path);
        return {
            statusCode: 404,
            headers,
            body: JSON.stringify({ error: 'Not found', path, method })
        };
    } catch (error) {
        // Log the raw error object with safe serialization
        console.error('=== Handler Error ===');
        console.error('Error occurred:', error);
        console.error('Error type:', typeof error);
        
        // Extract error message - be very defensive
        let errorMessage = 'Internal server error';
        let errorCode = 'UNKNOWN_ERROR';
        let errorType = 'Error';
        let errorStack = null;
        
        if (error) {
            try {
                errorMessage = error.message || error.errorMessage || String(error) || 'Unknown error';
                errorCode = error.code || error.errorCode || error.statusCode || 'UNKNOWN_ERROR';
                errorType = error.name || (error.constructor && error.constructor.name) || 'Error';
                errorStack = error.stack ? error.stack.substring(0, 1000) : null;
                
                console.error('Extracted error details:', {
                    message: errorMessage,
                    code: errorCode,
                    type: errorType,
                    hasStack: !!errorStack
                });
            } catch (extractErr) {
                console.error('Error extraction failed:', extractErr);
                errorMessage = 'Error extraction failed: ' + String(extractErr);
            }
        } else {
            console.error('Error is null/undefined');
            errorMessage = 'Error object is null or undefined';
            errorCode = 'NULL_ERROR';
        }
        
        // Build error response - always include all fields
        const errorResponse = {
            error: errorMessage,
            message: errorMessage,
            code: String(errorCode),
            type: String(errorType),
            timestamp: new Date().toISOString()
        };
        
        // Add optional fields
        if (error && error.statusCode) {
            errorResponse.statusCode = error.statusCode;
        }
        if (error && error.requestId) {
            errorResponse.requestId = error.requestId;
        }
        if (errorStack) {
            errorResponse.stack = errorStack;
        }
        
        console.error('Error response to return:', JSON.stringify(errorResponse, null, 2));
        
        // Always return a proper response
        return {
            statusCode: 500,
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Headers': 'Content-Type,Authorization',
                'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
            },
            body: JSON.stringify(errorResponse)
        };
    }
};

async function handleUpload(event, userId, headers) {
    try {
        console.log('Upload request received for user:', userId);
        console.log('Event body:', event.body ? 'present' : 'missing');
        
        if (!event.body) {
            throw new Error('Request body is missing');
        }
        
        let body;
        try {
            body = JSON.parse(event.body);
        } catch (parseError) {
            console.error('JSON parse error:', parseError);
            throw new Error('Invalid JSON in request body: ' + parseError.message);
        }
        
        const { fileName, fileContent, contentType } = body;
        
        if (!fileName) {
            throw new Error('Missing fileName in request body');
        }
        
        if (!fileContent) {
            throw new Error('Missing fileContent in request body');
        }
        
        const fileId = `${Date.now()}-${fileName.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
        const key = `${userId}/${fileId}`;

        console.log('Uploading to S3:', { bucket: BUCKET_NAME, key, contentType, fileSize: fileContent.length });
        
        // Upload to S3
        let buffer;
        try {
            buffer = Buffer.from(fileContent, 'base64');
            console.log('Buffer created, size:', buffer.length);
        } catch (bufferError) {
            console.error('Buffer creation error:', bufferError);
            throw new Error('Failed to decode base64 file content: ' + bufferError.message);
        }
        
        try {
            await s3.putObject({
                Bucket: BUCKET_NAME,
                Key: key,
                Body: buffer,
                ContentType: contentType || 'application/octet-stream'
            }).promise();
            console.log('S3 upload successful');
        } catch (s3Error) {
            console.error('S3 upload error:', s3Error);
            throw new Error('S3 upload failed: ' + s3Error.message + ' (Code: ' + s3Error.code + ')');
        }

        console.log('Saving to DynamoDB:', { table: TABLE_NAME, userId, fileId });
        
        // Save metadata to DynamoDB
        try {
            await dynamodb.put({
                TableName: TABLE_NAME,
                Item: {
                    userId,
                    fileId,
                    fileName,
                    contentType: contentType || 'application/octet-stream',
                    size: buffer.length,
                    uploadDate: new Date().toISOString(),
                    s3Key: key
                }
            }).promise();
            console.log('DynamoDB save successful');
        } catch (dbError) {
            console.error('DynamoDB error:', dbError);
            // Try to delete from S3 if DynamoDB fails
            try {
                await s3.deleteObject({ Bucket: BUCKET_NAME, Key: key }).promise();
                console.log('Cleaned up S3 object after DynamoDB failure');
            } catch (cleanupError) {
                console.error('Cleanup error:', cleanupError);
            }
            throw new Error('DynamoDB save failed: ' + dbError.message + ' (Code: ' + dbError.code + ')');
        }

        console.log('Upload completed successfully');
        
        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ 
                message: 'File uploaded successfully',
                fileId,
                fileName
            })
        };
    } catch (error) {
        console.error('=== Upload Error ===');
        console.error('Error object:', JSON.stringify(error, Object.getOwnPropertyNames(error)));
        console.error('Error details:', {
            message: error?.message,
            code: error?.code,
            statusCode: error?.statusCode,
            name: error?.name,
            stack: error?.stack
        });
        
        // Create a more descriptive error message
        let errorMsg = 'Upload failed: ';
        if (error?.message) {
            errorMsg += error.message;
        } else if (error?.code) {
            errorMsg += `Error code: ${error.code}`;
        } else {
            errorMsg += 'Unknown error occurred';
        }
        
        // Preserve original error properties if available
        const enhancedError = new Error(errorMsg);
        if (error?.code) enhancedError.code = error.code;
        if (error?.statusCode) enhancedError.statusCode = error.statusCode;
        if (error?.name) enhancedError.name = error.name;
        if (error?.stack) enhancedError.stack = error.stack;
        
        throw enhancedError;
    }
}

async function handleListFiles(userId, headers) {
    try {
        console.log('Listing files for user:', userId);
        console.log('Table name:', TABLE_NAME);
        console.log('DynamoDB client region:', AWS.config.region);
        
        const result = await dynamodb.query({
            TableName: TABLE_NAME,
            KeyConditionExpression: 'userId = :userId',
            ExpressionAttributeValues: {
                ':userId': userId
            }
        }).promise();

        console.log('Query result:', JSON.stringify(result, null, 2));
        console.log('Found files:', result.Items?.length || 0);
        
        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ files: result.Items || [] })
        };
    } catch (error) {
        console.error('=== List Files Error ===');
        console.error('Error type:', typeof error);
        console.error('Error message:', error?.message);
        console.error('Error code:', error?.code);
        console.error('Error name:', error?.name);
        console.error('Full error:', error);
        if (error.stack) {
            console.error('Stack:', error.stack);
        }
        
        // Create a descriptive error
        const errorMsg = error?.message || error?.toString() || 'Unknown error';
        const errorCode = error?.code || 'UNKNOWN_ERROR';
        const enhancedError = new Error(`List files failed: ${errorMsg} (${errorCode})`);
        enhancedError.code = errorCode;
        enhancedError.originalError = error;
        throw enhancedError;
    }
}

async function handleDownload(event, userId, headers, path) {
    try {
        const fileId = path.split('/download/')[1];
        console.log('Download request:', { userId, fileId });
        
        if (!fileId) {
            throw new Error('File ID is required');
        }
        
        // Get metadata from DynamoDB
        const result = await dynamodb.get({
            TableName: TABLE_NAME,
            Key: { userId, fileId }
        }).promise();

        if (!result.Item) {
            return {
                statusCode: 404,
                headers,
                body: JSON.stringify({ error: 'File not found' })
            };
        }

        // Generate presigned URL
        const url = s3.getSignedUrl('getObject', {
            Bucket: BUCKET_NAME,
            Key: result.Item.s3Key,
            Expires: 300 // 5 minutes
        });

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ 
                downloadUrl: url,
                fileName: result.Item.fileName
            })
        };
    } catch (error) {
        console.error('Download error:', error);
        throw error;
    }
}

async function handleDelete(event, userId, headers, path) {
    try {
        const fileId = path.split('/delete/')[1];
        console.log('Delete request:', { userId, fileId });
        
        if (!fileId) {
            throw new Error('File ID is required');
        }
        
        // Get file info
        const result = await dynamodb.get({
            TableName: TABLE_NAME,
            Key: { userId, fileId }
        }).promise();

        if (!result.Item) {
            return {
                statusCode: 404,
                headers,
                body: JSON.stringify({ error: 'File not found' })
            };
        }

        // Delete from S3
        await s3.deleteObject({
            Bucket: BUCKET_NAME,
            Key: result.Item.s3Key
        }).promise();

        // Delete from DynamoDB
        await dynamodb.delete({
            TableName: TABLE_NAME,
            Key: { userId, fileId }
        }).promise();

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ message: 'File deleted successfully' })
        };
    } catch (error) {
        console.error('Delete error:', error);
        throw error;
    }
}

async function handleShare(event, headers, path) {
    try {
        const pathParts = path.split('/').filter(p => p); // Remove empty strings
        const userId = pathParts[1]; // /share/userId/fileId
        const fileId = pathParts[2];
        
        console.log('Share request:', { userId, fileId, pathParts });
        
        if (!userId || !fileId) {
            throw new Error('UserId and FileId are required');
        }
        
        // Get file info
        const result = await dynamodb.get({
            TableName: TABLE_NAME,
            Key: { userId, fileId }
        }).promise();

        if (!result.Item) {
            return {
                statusCode: 404,
                headers,
                body: JSON.stringify({ error: 'File not found' })
            };
        }

        // Generate shareable presigned URL (valid for 7 days)
        const url = s3.getSignedUrl('getObject', {
            Bucket: BUCKET_NAME,
            Key: result.Item.s3Key,
            Expires: 604800 // 7 days
        });

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ 
                shareUrl: url,
                fileName: result.Item.fileName,
                expiresIn: '7 days'
            })
        };
    } catch (error) {
        console.error('Share error:', error);
        throw error;
    }
}