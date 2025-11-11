// Simple test script to verify Lambda configuration
// This can be run locally with: node test-lambda.js

const AWS = require('aws-sdk');

// Configure AWS (make sure your AWS credentials are set)
const s3 = new AWS.S3({ region: 'us-east-1' });
const dynamodb = new AWS.DynamoDB.DocumentClient({ region: 'us-east-1' });
const dynamodbService = new AWS.DynamoDB({ region: 'us-east-1' }); // For describeTable

const BUCKET_NAME = 'skypocket-demo-2024-unique';
const TABLE_NAME = 'SkyPocketFiles';

async function testAWSResources() {
    console.log('Testing AWS Resources...\n');
    
    // Test S3 Bucket
    console.log('1. Testing S3 Bucket:', BUCKET_NAME);
    try {
        await s3.headBucket({ Bucket: BUCKET_NAME }).promise();
        console.log('   ✓ S3 bucket exists and is accessible\n');
    } catch (error) {
        console.error('   ✗ S3 bucket error:', error.message);
        console.error('   Code:', error.code);
        if (error.code === 'NotFound') {
            console.error('   → Bucket does not exist. Create it first.');
        } else if (error.code === '403' || error.code === 'Forbidden') {
            console.error('   → Permission denied. Check IAM permissions.');
        }
        console.log('');
    }
    
    // Test DynamoDB Table
    console.log('2. Testing DynamoDB Table:', TABLE_NAME);
    try {
        const result = await dynamodbService.describeTable({ TableName: TABLE_NAME }).promise();
        console.log('   ✓ DynamoDB table exists');
        console.log('   Table status:', result.Table.TableStatus);
        console.log('   Key schema:', JSON.stringify(result.Table.KeySchema, null, 2));
        console.log('');
    } catch (error) {
        console.error('   ✗ DynamoDB table error:', error.message);
        console.error('   Code:', error.code);
        if (error.code === 'ResourceNotFoundException') {
            console.error('   → Table does not exist. Create it with:');
            console.error('     - Partition key: userId (String)');
            console.error('     - Sort key: fileId (String)');
        } else if (error.code === 'AccessDeniedException') {
            console.error('   → Permission denied. Check IAM permissions.');
        }
        console.log('');
    }
    
    // Test DynamoDB Query
    console.log('3. Testing DynamoDB Query');
    try {
        const testUserId = 'test-user-123';
        const result = await dynamodb.query({
            TableName: TABLE_NAME,
            KeyConditionExpression: 'userId = :userId',
            ExpressionAttributeValues: {
                ':userId': testUserId
            },
            Limit: 1
        }).promise();
        console.log('   ✓ DynamoDB query works');
        console.log('   Found', result.Items.length, 'items\n');
    } catch (error) {
        console.error('   ✗ DynamoDB query error:', error.message);
        console.error('   Code:', error.code);
        console.log('');
    }
    
    // Test S3 Put
    console.log('4. Testing S3 Put Object');
    try {
        const testKey = 'test/test-file.txt';
        await s3.putObject({
            Bucket: BUCKET_NAME,
            Key: testKey,
            Body: 'test content',
            ContentType: 'text/plain'
        }).promise();
        console.log('   ✓ S3 put works');
        
        // Clean up
        await s3.deleteObject({ Bucket: BUCKET_NAME, Key: testKey }).promise();
        console.log('   ✓ Test file cleaned up\n');
    } catch (error) {
        console.error('   ✗ S3 put error:', error.message);
        console.error('   Code:', error.code);
        console.log('');
    }
    
    console.log('Test completed!');
}

testAWSResources().catch(console.error);

